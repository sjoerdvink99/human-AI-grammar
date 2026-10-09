// The single model-provider seam. Every model step calls callModel().
// Provider: the local Claude Code CLI (`claude -p --output-format json`), with CLAUDECODE removed.
import { spawn } from 'node:child_process';

export interface ModelCallOptions {
  system?: string;
  timeoutMs?: number;
}

export async function callModel(prompt: string, opts: ModelCallOptions = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (opts.system) args.push('--append-system-prompt', opts.system);
  const bin = process.env.CLAUDE_BIN || 'claude';

  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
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
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 800)));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error('could not parse CLI JSON output'));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

/** Pull the first JSON object out of a model reply (handles ```json fences and surrounding prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in model output');
  return JSON.parse(body.slice(start, end + 1));
}
