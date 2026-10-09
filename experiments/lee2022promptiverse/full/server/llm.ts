// The single swap point for the model provider.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';

export interface ModelCallOptions {
  /** system-style instructions for the model role */
  system: string;
  /** user content */
  prompt: string;
  timeoutMs?: number;
}

export async function callModel({ system, prompt, timeoutMs = 180_000 }: ModelCallOptions): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const bin = process.env.CLAUDE_BIN ?? 'claude';
  const args = ['-p', '--output-format', 'json', '--append-system-prompt', system];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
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
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${err || out}`.slice(0, 1000)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from a model reply (tolerates code fences / prose). */
export function parseJsonReply<T = unknown>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('model reply contained no JSON object');
  return JSON.parse(body.slice(start, end + 1)) as T;
}
