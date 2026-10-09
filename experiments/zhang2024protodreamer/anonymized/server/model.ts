import { spawn } from 'node:child_process';

export interface ModelCallOptions {
  system?: string;
  model?: string; // provider-specific model name
  timeoutMs?: number;
}

/**
 * The single provider function. Every model step goes through here.
 * Current provider: local Claude Code CLI (`claude -p --output-format json`),
 * launched with CLAUDECODE removed from the environment.
 * To swap providers, replace the body of this function.
 */
export async function callModel(prompt: string, opts: ModelCallOptions = {}): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', ''];
  const model = opts.model ?? process.env.CLAUDE_MODEL;
  if (model) args.push('--model', model);
  if (opts.system) args.push('--system-prompt', opts.system);

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Model call timed out'));
    }, opts.timeoutMs ?? 240_000);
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
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
