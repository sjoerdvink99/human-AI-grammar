// model_1 (language model). Every generative step goes through callModel(), so the
// provider can be swapped here. The default provider is the local Claude Code CLI.
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelRequest {
  /** Name of the design operation, for logging (e.g. "p2.generate"). */
  op: string;
  system: string;
  prompt: string;
  /** JSON Schema for structured output. */
  schema: object;
}

const MODEL = process.env.SYSTEMX_MODEL ?? 'sonnet';
const MAX_PARALLEL = Number(process.env.SYSTEMX_MODEL_PARALLEL ?? 3);
const TIMEOUT_MS = Number(process.env.SYSTEMX_MODEL_TIMEOUT_MS ?? 240_000);

let active = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (active < MAX_PARALLEL) { active++; return; }
  await new Promise<void>((r) => queue.push(r));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

/** Calls model_1 and returns its structured JSON output, validated by `validate`. */
export async function callModel<T>(req: ModelRequest, validate: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await claudeCli(req);
      return validate(raw);
    } catch (e) {
      lastErr = e;
      console.warn(`[model_1 ${req.op}] attempt ${attempt + 1} failed:`, (e as Error).message);
    }
  }
  throw lastErr;
}

async function claudeCli(req: ModelRequest): Promise<unknown> {
  await acquire();
  const started = Date.now();
  try {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p',
      '--output-format', 'json',
      '--model', MODEL,
      '--tools', '',
      '--no-session-persistence',
      '--system-prompt', req.system,
      '--json-schema', JSON.stringify(req.schema),
    ];
    const out = await new Promise<string>((resolve, reject) => {
      const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '';
      let stderr = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model timeout')); }, TIMEOUT_MS);
      child.stdout.on('data', (d) => (stdout += d));
      child.stderr.on('data', (d) => (stderr += d));
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !stdout) reject(new Error(`claude exited ${code}: ${stderr.slice(0, 500)}`));
        else resolve(stdout);
      });
      child.stdin.end(req.prompt);
    });
    const envelope = JSON.parse(out);
    if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
    if (envelope.structured_output !== undefined) return envelope.structured_output;
    // Fallback: parse JSON from the text result.
    const text: string = envelope.result ?? '';
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('model returned no JSON');
    return JSON.parse(m[0]);
  } finally {
    console.log(`[model_1 ${req.op}] ${Date.now() - started}ms`);
    release();
  }
}

// --- small validation helpers -------------------------------------------------
export function asObject(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('expected object');
  return v as Record<string, unknown>;
}
export function asString(v: unknown, field: string): string {
  if (typeof v !== 'string' || !v.trim()) throw new Error(`expected non-empty string for ${field}`);
  return v.trim();
}
export function asArray(v: unknown, field: string): unknown[] {
  if (!Array.isArray(v)) throw new Error(`expected array for ${field}`);
  return v;
}
