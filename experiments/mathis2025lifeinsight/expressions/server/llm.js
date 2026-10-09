// Single provider boundary: every model step goes through callModel().
// Swap this implementation to use a different provider (e.g. the Anthropic API).
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180_000);

/**
 * @param {object} opts
 * @param {string} opts.system   system prompt
 * @param {string} opts.prompt   user prompt
 * @param {string[]} [opts.imagePaths]  local image files the model must look at
 * @returns {Promise<string>} the model's text reply
 */
export function callModel({ system, prompt, imagePaths = [] }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const args = ['-p', prompt, '--output-format', 'json', '--system-prompt', system];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  if (imagePaths.length) {
    // The CLI sees images by reading them with its Read tool; allow only that.
    const dirs = [...new Set(imagePaths.map((p) => p.slice(0, p.lastIndexOf('/'))))];
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', ...dirs);
  } else {
    args.push('--tools', '');
  }

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`model error: ${parsed.result || parsed.subtype || 'unknown'}`));
      }
      resolve(parsed.result);
    });
  });
}
