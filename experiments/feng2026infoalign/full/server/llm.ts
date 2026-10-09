// The single model-provider boundary. Every model step in the design goes through callModel().
// Swap providers by reimplementing this function. The rest of the server only knows roles, prompts, and schemas.
import { spawn } from 'node:child_process';

/** Distinct model roles from the design: model_1 = language model, model_2 = image (SVG icon) generator. */
export type ModelRole = 'model_1' | 'model_2';

export interface ModelRequest {
  /** name of the design operation, used for logging */
  operation: string;
  system: string;
  prompt: string;
  /** JSON Schema of the structured output */
  schema: object;
}

const ROLE_CONFIG: Record<ModelRole, { model?: string; timeoutMs: number }> = {
  model_1: { model: process.env.MODEL_1 || undefined, timeoutMs: 240_000 },
  model_2: { model: process.env.MODEL_2 || undefined, timeoutMs: 300_000 },
};

export class ModelError extends Error {}

export async function callModel<T>(role: ModelRole, req: ModelRequest): Promise<T> {
  const cfg = ROLE_CONFIG[role];
  const args = [
    '-p',
    '--output-format',
    'json',
    '--json-schema',
    JSON.stringify(req.schema),
    '--tools',
    '',
    '--no-session-persistence',
    '--system-prompt',
    req.system,
  ];
  if (cfg.model) args.push('--model', cfg.model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new ModelError(`${req.operation}: model timed out after ${cfg.timeoutMs / 1000}s`));
    }, cfg.timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new ModelError(`${req.operation}: could not start claude CLI (${e.message})`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`${req.operation}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });

  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new ModelError(`${req.operation}: unreadable CLI output`);
  }
  if (envelope.is_error) throw new ModelError(`${req.operation}: ${envelope.result ?? 'model error'}`);
  let data = envelope.structured_output;
  if (data === undefined && typeof envelope.result === 'string') {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) data = JSON.parse(m[0]);
  }
  if (data === undefined) throw new ModelError(`${req.operation}: no structured output`);
  console.log(`[${role} ${req.operation}] ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return data as T;
}
