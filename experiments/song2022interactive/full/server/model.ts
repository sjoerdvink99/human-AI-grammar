// The single provider boundary for every [model …] step.
// Swap the body of callModel() to use another provider (e.g. an HTTP API).
import { spawn } from 'node:child_process';

export interface ModelRequest {
  /** Distinct role prompt (model_1 vs model_2 have separate system prompts). */
  system: string;
  prompt: string;
  /** JSON schema the output must follow. */
  schema: object;
  timeoutMs?: number;
}

const CLI = process.env.CLAUDE_BIN ?? 'claude';
const MODEL = process.env.CLAUDE_MODEL; // optional, e.g. "sonnet" or "haiku"

export async function callModel<T>(req: ModelRequest): Promise<T> {
  const args = [
    '-p',
    '--output-format',
    'json',
    '--tools',
    '',
    '--no-session-persistence',
    '--system-prompt',
    req.system,
    '--json-schema',
    JSON.stringify(req.schema),
  ];
  if (MODEL) args.push('--model', MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLI, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('model call timed out'));
    }, req.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => (clearTimeout(timer), reject(e)));
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`claude exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(req.prompt);
  });

  const envelope = JSON.parse(stdout);
  if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output != null) return envelope.structured_output as T;
  // Fallback: parse JSON out of the text result.
  const text: string = envelope.result ?? '';
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('model returned no JSON');
  return JSON.parse(m[0]) as T;
}

/** Run async tasks with bounded concurrency. */
export async function pool<T, R>(items: T[], limit: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

export function chunk<T>(xs: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}
