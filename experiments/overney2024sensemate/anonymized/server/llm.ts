import { spawn } from 'node:child_process';

/**
 * The single provider boundary. Every model step goes through callModel().
 * Swap the body to use a different provider (e.g. an HTTP API) without touching the pipeline.
 *
 * Current provider: the locally installed Claude Code CLI, run as
 *   claude -p --output-format json --json-schema <schema> --model <model> --system-prompt <system> --tools ""
 * with the CLAUDECODE environment variable removed.
 */
export interface ModelRequest {
  /** design actor, e.g. "model_1" or "model_2" — selects the configuration */
  role: ModelRole;
  system: string;
  prompt: string;
  /** JSON Schema for the structured output */
  schema: object;
}

export type ModelRole = 'model_1' | 'model_2';

/** Distinct model roles have distinct configurations. */
export const MODEL_CONFIG: Record<ModelRole, { model: string; timeoutMs: number }> = {
  model_1: { model: process.env.MODEL_1 ?? 'haiku', timeoutMs: 180_000 },
  model_2: { model: process.env.MODEL_2 ?? 'sonnet', timeoutMs: 300_000 },
};

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const cfg = MODEL_CONFIG[req.role];
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', cfg.model,
    '--system-prompt', req.system,
    '--json-schema', JSON.stringify(req.schema),
    '--tools', '',
    '--no-session-persistence',
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${req.role} timed out after ${cfg.timeoutMs} ms`));
    }, cfg.timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });

  let envelope: any;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`Could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`Model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output) return envelope.structured_output as T;
  // fallback: parse the text result
  const text = String(envelope.result ?? '');
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Model returned no JSON');
  return JSON.parse(match[0]) as T;
}
