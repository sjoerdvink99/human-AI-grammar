import { spawn } from 'node:child_process';

/**
 * The single provider boundary for every model step (model_1..model_4).
 * Currently: the locally installed Claude Code CLI (`claude -p --output-format json`),
 * started with CLAUDECODE removed from the environment. Replace this function to swap providers.
 */
export async function callModel(opts: {
  system: string;
  prompt: string;
  model?: string;
  timeoutMs?: number;
}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    opts.prompt,
    '--output-format',
    'json',
    '--model',
    opts.model ?? 'haiku',
    '--system-prompt',
    opts.system,
    '--tools',
    '',
    '--no-session-persistence',
  ];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('model call timed out'));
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
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${err || out.slice(0, 500)}`));
      }
    });
  });
}

/** Extract the first JSON value from model text (handles ```json fences and prose around it). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start];
  const close = open === '[' ? ']' : '}';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Call the model and validate its JSON output; retry once with the validation error on failure. */
export async function callModelJson<T>(
  opts: { system: string; prompt: string; model?: string },
  validate: (v: unknown) => T,
): Promise<T> {
  let lastErr: unknown;
  let prompt = opts.prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ ...opts, prompt });
    try {
      return validate(extractJson(text));
    } catch (e) {
      lastErr = e;
      prompt = `${opts.prompt}\n\nYour previous output was invalid (${(e as Error).message}). Return ONLY the JSON described.`;
    }
  }
  throw lastErr;
}
