import { spawn } from 'node:child_process';

export interface CallModelOptions {
  system?: string;
  model?: string;
  timeoutMs?: number;
}

/**
 * The single provider boundary. Every model step goes through this function.
 * Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
 * started with CLAUDECODE removed from the environment. Swap the body to use another provider.
 */
export async function callModel(prompt: string, opts: CallModelOptions = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--model', opts.model ?? process.env.CLAUDE_MODEL ?? 'haiku'];
  if (opts.system) args.push('--system-prompt', opts.system);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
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
      if (code !== 0) return reject(new Error(`claude exited with ${code}: ${err || out}`.slice(0, 1000)));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`Could not parse CLI output: ${out.slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON value from a model reply (tolerates code fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model reply');
  const open = body[start];
  const close = open === '[' ? ']' : '}';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}
