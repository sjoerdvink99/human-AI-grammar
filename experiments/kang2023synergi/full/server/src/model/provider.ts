import { spawn } from 'node:child_process';

/**
 * The single swappable entry point for generative model calls (model_3).
 * Current provider: the locally installed Claude Code CLI, invoked as
 * `claude -p --output-format json` with CLAUDECODE removed from the environment.
 */
export interface ModelCall {
  role: string; // design actor, e.g. "model_3"
  system?: string;
  prompt: string;
  timeoutMs?: number;
}

export async function callModel({ system, prompt, timeoutMs = 180_000 }: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  if (system) args.push('--append-system-prompt', system);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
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
        if (parsed.is_error) return reject(new Error(String(parsed.result || 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON value from a model response (tolerates code fences / prose). */
export function parseJsonLoose<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1)) as T;
}
