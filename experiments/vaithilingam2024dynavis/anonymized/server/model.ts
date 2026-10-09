// The single provider function for every [model ...] step.
// Swap the implementation here to use another provider.
import { spawn } from 'node:child_process';

export interface ModelCall {
  /** short name of the model role, for logs */
  role: string;
  system: string;
  prompt: string;
}

const MODEL = process.env.MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180_000);

/** Calls the model and returns its text reply. */
export async function callModel({ role, system, prompt }: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', system,
  ];
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model call "${role}" timed out`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 2000)));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });
  const parsed = JSON.parse(stdout) as { result?: string; is_error?: boolean };
  if (parsed.is_error || typeof parsed.result !== 'string') {
    throw new Error(`model call "${role}" failed: ${stdout.slice(0, 500)}`);
  }
  console.log(`[model] ${role} ${Date.now() - started}ms`);
  return parsed.result;
}

/** Extracts the first JSON object from a model reply (tolerates code fences and prose). */
export function parseJsonReply<T = unknown>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('model reply contained no JSON object');
  return JSON.parse(body.slice(start, end + 1)) as T;
}

/** Calls the model expecting JSON, retrying once with the parse error if needed. */
export async function callModelJson<T>(call: ModelCall, check?: (v: T) => string | null): Promise<T> {
  let prompt = call.prompt;
  let lastErr = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ ...call, prompt });
    try {
      const value = parseJsonReply<T>(text);
      const problem = check?.(value) ?? null;
      if (!problem) return value;
      lastErr = problem;
    } catch (e) {
      lastErr = (e as Error).message;
    }
    prompt = `${call.prompt}\n\nYour previous reply was rejected: ${lastErr}\nReply again with a single valid JSON object only.`;
  }
  throw new Error(`model "${call.role}" returned invalid output: ${lastErr}`);
}
