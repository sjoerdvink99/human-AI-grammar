import { spawn } from 'node:child_process';
import os from 'node:os';

/**
 * The single provider function. Every model step goes through here, so swapping
 * the provider (e.g. to the Anthropic API) means changing only this function.
 * Current implementation: the locally installed Claude Code CLI in print mode.
 */
export async function callModel(prompt: string, opts: { timeoutMs?: number } = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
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
      if (code !== 0) return reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result ?? 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error('Could not parse CLI output: ' + out.slice(0, 300)));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Extract the first JSON value from model text (tolerates code fences / prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model output');
  const open = body[start];
  const close = open === '[' ? ']' : '}';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}
