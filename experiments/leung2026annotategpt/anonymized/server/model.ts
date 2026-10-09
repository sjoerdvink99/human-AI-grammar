// The one place where a model is called. Swap the body of `callModel` to change provider.
import { spawn } from 'node:child_process';

export interface ModelCall {
  /** distinct model roles (model_1, model_2) get separate system prompts */
  system: string;
  prompt: string;
  /** files the model may read (e.g. image crops); enables the Read tool for that directory */
  readDir?: string;
  timeoutMs?: number;
}

export async function callModel({ system, prompt, readDir, timeoutMs = 180_000 }: ModelCall): Promise<string> {
  const args = ['-p', '--output-format', 'json', '--append-system-prompt', system];
  if (process.env.MODEL_NAME) args.push('--model', process.env.MODEL_NAME);
  if (readDir) args.push('--add-dir', readDir, '--allowedTools', 'Read');
  else args.push('--disallowedTools', 'Bash,Edit,Write,WebFetch,WebSearch,Read,Glob,Grep,Task');

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('model call timed out'));
    }, timeoutMs);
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
        reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 800)));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Pull the first JSON object out of a model reply (tolerates code fences / prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('model reply contained no JSON object');
  return JSON.parse(body.slice(start, end + 1));
}
