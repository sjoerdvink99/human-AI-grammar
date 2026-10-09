// The single provider seam. Every text model step (model_2 extract, model_3 generate) goes through
// callModel(). Swap the body to use an API SDK instead of the local Claude Code CLI.
import { spawn } from 'node:child_process';
import os from 'node:os';

export type ModelRole = 'model_2' | 'model_3';

/** Per-role configuration: distinct model roles get distinct configs (see design: model_2, model_3). */
const ROLE_CONFIG: Record<ModelRole, { model: string; system: string; timeoutMs: number }> = {
  model_2: {
    model: process.env.MODEL_2 ?? 'haiku',
    system: 'You convert spoken requests into structured data for a scene-building application. Return only data matching the schema.',
    timeoutMs: 90_000,
  },
  model_3: {
    model: process.env.MODEL_3 ?? 'sonnet',
    system: 'You are a vector illustrator and scene designer. You draw with simple SVG-like primitives and return only data matching the schema.',
    timeoutMs: 240_000,
  },
};

export class ModelError extends Error {}

export async function callModel<T = unknown>(role: ModelRole, prompt: string, schema: object): Promise<T> {
  const cfg = ROLE_CONFIG[role];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p', '--output-format', 'json',
    '--model', cfg.model,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', cfg.system,
    '--json-schema', JSON.stringify(schema),
  ];
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new ModelError(`${role} timed out`)); }, cfg.timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(new ModelError(`could not start claude CLI: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new ModelError(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });
  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try { envelope = JSON.parse(stdout); } catch { throw new ModelError('CLI returned non-JSON output'); }
  if (envelope.is_error) throw new ModelError(`model error: ${String(envelope.result).slice(0, 300)}`);
  console.log(`[${role}] ${cfg.model} ${Date.now() - started}ms`);
  if (envelope.structured_output !== undefined) return envelope.structured_output as T;
  // Fallback: parse JSON from the text result.
  const text = envelope.result ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new ModelError('model returned no JSON');
  return JSON.parse(m[0]) as T;
}
