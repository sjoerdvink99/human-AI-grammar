// The single provider boundary: every model step goes through callModel().
// Default provider: the local Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap the body to change provider.
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelCall { system: string; prompt: string; model?: string; timeoutMs?: number }

export async function callModel({ system, prompt, model, timeoutMs = 180_000 }: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', system];
  const m = model ?? process.env.CLAUDE_MODEL ?? 'sonnet';
  if (m) args.push('--model', m);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('model call timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out) as { result?: string; is_error?: boolean };
        if (parsed.is_error || typeof parsed.result !== 'string') return reject(new Error(`model error: ${parsed.result ?? err}`));
        resolve(parsed.result);
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON value from a model reply (tolerates code fences and prose). */
export function parseJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start], close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Call the model and validate the JSON; retry once with the validation error fed back. */
export async function callModelJson<T>(call: ModelCall, validate: (v: unknown) => T): Promise<T> {
  let prompt = call.prompt;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ ...call, prompt });
    try {
      return validate(parseJson(text));
    } catch (e) {
      lastErr = e;
      prompt = `${call.prompt}\n\nYour previous reply was invalid (${(e as Error).message}). Reply again with only valid JSON in the required format.`;
    }
  }
  throw lastErr;
}
