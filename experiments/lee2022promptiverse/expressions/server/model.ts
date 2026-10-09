import { spawn } from 'node:child_process';

/**
 * The single provider boundary for every model step.
 * Currently: the local Claude Code CLI (`claude -p --output-format json`), with CLAUDECODE removed
 * from the environment. Swap the body of this function to change provider.
 */
export async function callModel(opts: { system: string; prompt: string; timeoutMs?: number }): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--append-system-prompt', opts.system];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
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
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`Could not parse CLI output: ${out.slice(0, 500)}`));
      }
    });
    child.stdin.write(opts.prompt);
    child.stdin.end();
  });
}

/** Pull the first JSON object/array out of a model reply (tolerates ``` fences and chatter). */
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
export async function callModelJson<T>(
  opts: { system: string; prompt: string },
  validate: (raw: unknown) => T,
): Promise<T> {
  let lastErr: unknown;
  let prompt = opts.prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel({ system: opts.system, prompt });
      return validate(extractJson(text));
    } catch (e) {
      lastErr = e;
      prompt = `${opts.prompt}\n\nYour previous reply was invalid (${(e as Error).message}). Reply with ONLY the JSON object.`;
    }
  }
  throw lastErr;
}
