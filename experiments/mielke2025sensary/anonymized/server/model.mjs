// Swappable model provider. The design contains NO model steps (every transformation is a human or tool step),
// so nothing in the application calls this function. It exists so that a model step added to the design later has
// one place to go through: replace the body to switch providers.
//
// Implementation: the locally installed Claude Code CLI, `claude -p --output-format json`, started with the
// CLAUDECODE environment variable removed.
import { spawn } from 'node:child_process';

/**
 * @param {string} prompt
 * @param {{ system?: string, timeoutMs?: number }} [opts]
 * @returns {Promise<string>} the model's text result
 */
export function callModel(prompt, opts = {}) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (opts.system) args.push('--append-system-prompt', opts.system);
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('model call timed out'));
    }, opts.timeoutMs ?? 120_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err}`));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(parsed.result ?? 'model error'));
        resolve(String(parsed.result ?? ''));
      } catch (e) {
        reject(new Error(`could not parse claude output: ${e}`));
      }
    });
    child.stdin.end(prompt);
  });
}
