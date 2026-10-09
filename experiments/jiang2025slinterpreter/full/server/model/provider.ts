// The single function through which every language-model call goes.
// Swap the body of callModel to use a different provider (e.g. an HTTP API).
import { spawn } from 'node:child_process';

export interface ModelRequest {
  system: string;
  prompt: string;
  timeoutMs?: number;
}

export async function callModel(req: ModelRequest): Promise<string> {
  return callClaudeCli(req);
}

function callClaudeCli({ system, prompt, timeoutMs = 240_000 }: ModelRequest): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE; // allow nested invocation of the CLI
  const args = ['-p', '--output-format', 'json', '--append-system-prompt', system, '--max-turns', '1', '--tools', ''];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`claude CLI timed out after ${timeoutMs} ms`));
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
        if (parsed.is_error) return reject(new Error(`claude CLI error: ${parsed.result ?? out.slice(0, 300)}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Extract the first JSON object/array from a model reply (handles ``` fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model reply');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}
