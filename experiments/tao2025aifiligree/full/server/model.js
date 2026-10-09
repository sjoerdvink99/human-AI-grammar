// The single model-provider function. Every [model …] step in the design goes through callModel().
// Provider: local Claude Code CLI (`claude -p --output-format json`), started with CLAUDECODE removed.
// To swap providers (e.g. a real diffusion backend or an API), replace this function.
import { spawn } from 'node:child_process';

const MODEL = process.env.MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.prompt          user prompt
 * @param {string} [opts.system]        appended system prompt
 * @param {string[]} [opts.readDirs]    directories the model may read files from (enables the Read tool)
 * @returns {Promise<string>}           the model's text result
 */
export function callModel({ prompt, system, readDirs = [] }) {
  const args = ['-p', '--output-format', 'json', '--model', MODEL];
  if (system) args.push('--append-system-prompt', system);
  if (readDirs.length) {
    args.push('--tools', 'Read', '--allowedTools', 'Read');
    for (const d of readDirs) args.push('--add-dir', d);
  } else {
    args.push('--tools', '');
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Model call timed out'));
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
        return reject(new Error(`Model CLI returned non-JSON (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
      if (parsed.is_error) return reject(new Error(`Model error: ${String(parsed.result).slice(0, 400)}`));
      resolve(String(parsed.result ?? ''));
    });
    child.stdin.end(prompt);
  });
}
