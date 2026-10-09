// The single model-provider function. Swap the body to use another provider.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 120000);

/**
 * @param {string} prompt   user turn
 * @param {{system?: string}} [opts]
 * @returns {Promise<string>} the model's text output
 */
export function callModel(prompt, { system } = {}) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence'];
  if (system) args.push('--system-prompt', system);
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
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
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result || 'Model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`Model CLI failed (code ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    // Prompt via stdin so long documents don't hit argv limits.
    child.stdin.end(prompt);
  });
}
