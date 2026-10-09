// The single model-provider function for language-model calls: the local Claude Code CLI.
// Swap the body of callModel to use another provider (an API SDK, a local model, ...).
import { spawn } from 'node:child_process';

export interface CallOptions {
  cwd?: string;
  allowedTools?: string[];
  timeoutMs?: number;
}

export async function callModel(prompt: string, opts: CallOptions = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', prompt, '--output-format', 'json'];
  if (opts.allowedTools?.length) args.push('--allowedTools', opts.allowedTools.join(','));
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { cwd: opts.cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('model call timed out'));
    }, opts.timeoutMs ?? 300_000);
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
        reject(new Error(`claude exited with ${code}: ${err || out.slice(0, 500)}`));
      }
    });
  });
}

/** Pull the first JSON object out of a model reply (tolerates code fences and prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('model reply contained no JSON object');
  return JSON.parse(body.slice(start, end + 1));
}
