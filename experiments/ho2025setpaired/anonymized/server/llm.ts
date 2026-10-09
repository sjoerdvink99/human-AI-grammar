import { spawn } from 'node:child_process';

/**
 * The single model provider entry point. Every [model …] step goes through here.
 * Current provider: the local Claude Code CLI (`claude -p --output-format json`),
 * started with CLAUDECODE removed from the environment. Swap this function to change provider.
 */
export async function callModel(system: string, prompt: string, opts: { timeoutMs?: number } = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--system-prompt', system, '--tools', ''];
  if (process.env.MODEL) args.push('--model', process.env.MODEL);
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Model call timed out'));
    }, opts.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result ?? 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Extract the first JSON value from a model reply (tolerates code fences / surrounding prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Call the model, parse JSON, validate; retry once with the validation error fed back. */
export async function callModelJson<T>(system: string, prompt: string, validate: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  let p = prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await callModel(system, p);
      return validate(extractJson(raw));
    } catch (e) {
      lastErr = e;
      p = `${prompt}\n\nYour previous reply was invalid: ${(e as Error).message}. Reply again with valid JSON only.`;
    }
  }
  throw lastErr;
}
