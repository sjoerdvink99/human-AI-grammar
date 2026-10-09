// Swappable model provider.
//
// design.json contains no [model …] step, so nothing in the application calls
// this function. It exists so that a future model step has exactly one place to
// go through: it runs the local Claude Code CLI (`claude -p --output-format json`)
// with CLAUDECODE removed from the environment. Replace the body to switch provider.
import { spawn } from 'node:child_process';

/**
 * @param {string} prompt
 * @param {{system?: string, timeoutMs?: number}} [opts]
 * @returns {Promise<string>} the model's text result
 */
export function callModel(prompt, opts = {}) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', prompt, '--output-format', 'json'];
  if (opts.system) args.push('--append-system-prompt', opts.system);
  return new Promise((resolvePromise, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('model call timed out')); }, opts.timeoutMs ?? 120000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err}`));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result)));
        resolvePromise(String(parsed.result ?? ''));
      } catch (e) {
        reject(e);
      }
    });
  });
}
