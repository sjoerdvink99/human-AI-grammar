import { spawn } from 'node:child_process';

/**
 * The single provider function for every model step. Swap this implementation
 * to change the provider. It currently shells out to the local Claude Code CLI.
 */
export interface ModelCall {
  role: 'model_1' | 'model_2';
  system: string;
  prompt: string;
  /** Absolute image paths (multimodal only, model_1). */
  images?: string[];
  /** Directories the CLI may read (needed for images). */
  readDirs?: string[];
}

const MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.CLAUDE_TIMEOUT_MS || 240000);

export async function callModel(call: ModelCall): Promise<string> {
  const args = ['-p', '--output-format', 'json', '--model', MODEL, '--system-prompt', call.system];
  let prompt = call.prompt;
  if (call.images?.length) {
    args.push('--allowedTools', 'Read');
    for (const d of call.readDirs ?? []) args.push('--add-dir', d);
    prompt += '\n\nImages attached by the user (read each with the Read tool before answering):\n' +
      call.images.map((p) => `- ${p}`).join('\n');
  } else {
    args.push('--tools', '');
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${err || out}`.slice(0, 2000)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract and parse the first JSON value from a model reply. */
export function parseJsonReply<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model reply');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1)) as T;
}

/** Call the model expecting JSON; validate it and retry once with the error if it fails. */
export async function callModelJson<T>(call: ModelCall, validate: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  let prompt = call.prompt;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ ...call, prompt });
    try {
      return validate(parseJsonReply(text));
    } catch (e) {
      lastErr = e;
      prompt = `${call.prompt}\n\nYour previous reply was invalid (${(e as Error).message}). Reply again with ONLY valid JSON matching the requested schema.`;
    }
  }
  throw lastErr;
}
