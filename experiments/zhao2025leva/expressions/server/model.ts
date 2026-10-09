import { spawn } from 'node:child_process';

/**
 * The single model-provider function. Every [model …] step in the design goes through here.
 * The current provider is the locally installed Claude Code CLI (`claude -p --output-format json`).
 * To swap providers, replace the body of this function.
 */
export interface ModelRequest {
  system: string;
  prompt: string;
  /** JSON schema for structured output */
  schema: object;
  /** a label for logging */
  op: string;
}

const MODEL = process.env.MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180_000);

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL,
    '--tools', '',
    '--system-prompt', req.system,
    '--json-schema', JSON.stringify(req.schema),
  ];
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`model call ${req.op} timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });
  let envelope: { is_error?: boolean; result?: string; structured_output?: unknown };
  try { envelope = JSON.parse(stdout); } catch { throw new Error(`unparseable CLI output for ${req.op}`); }
  if (envelope.is_error) throw new Error(`model error in ${req.op}: ${String(envelope.result).slice(0, 300)}`);
  let value = envelope.structured_output;
  if (value === undefined && typeof envelope.result === 'string') {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) value = JSON.parse(m[0]);
  }
  if (value === undefined) throw new Error(`no structured output for ${req.op}`);
  console.log(`[model] ${req.op} ${Date.now() - started}ms`);
  return value as T;
}
