// The single model-provider boundary. Every [model …] step goes through callModel().
// Implementation: the locally installed Claude Code CLI in print mode with
// structured output. Swap this function to change provider.
import { spawn } from 'node:child_process';

export interface ModelRequest {
  /** operation name, for logging */
  op: string;
  system: string;
  prompt: string;
  /** JSON Schema the output must satisfy */
  schema: object;
}

const MODEL = process.env.MODEL ?? 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 120_000);

export async function callModel<T>(req: ModelRequest): Promise<T> {
  try {
    return await callOnce<T>(req);
  } catch (e) {
    // One retry for transient CLI hangs or failures.
    console.warn(`[model] ${req.op} failed (${(e as Error).message}); retrying once`);
    return callOnce<T>(req);
  }
}

async function callOnce<T>(req: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p', req.prompt,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(req.schema),
    '--system-prompt', req.system,
    '--tools', '',
    '--model', MODEL,
  ];
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: process.env.MODEL_CWD ?? '/tmp', stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`Model call "${req.op}" timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`Unparseable CLI output for "${req.op}": ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`Model error in "${req.op}": ${String(envelope.result).slice(0, 300)}`);
  let value = envelope.structured_output;
  if (value === undefined && typeof envelope.result === 'string') {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) value = JSON.parse(m[0]);
  }
  if (value === undefined) throw new Error(`No structured output for "${req.op}"`);
  console.log(`[model] ${req.op} ${Date.now() - started}ms`);
  return value as T;
}
