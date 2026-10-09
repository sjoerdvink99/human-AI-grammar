// The single model-provider function. Swap this file to change provider.
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * Call the model with a fully composed prompt and return its text output.
 * Provider: local Claude Code CLI (`claude -p --output-format json`).
 * @param {string} prompt
 * @param {{system?: string}} [opts]
 * @returns {Promise<string>}
 */
export function callModel(prompt, opts = {}) {
  if (process.env.MOCK_MODEL) return Promise.resolve(mockResponse(prompt));
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (opts.system) args.push('--append-system-prompt', opts.system);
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
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result || 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error('Could not parse CLI JSON output'));
      }
    });
    child.stdin.end(prompt);
  });
}

// Deterministic stand-in used by tests and MOCK_MODEL=1 runs.
function mockResponse(prompt) {
  if (prompt.includes('JSON array')) {
    const n = Number((prompt.match(/exactly (\d+)/) || [])[1] || 3);
    return JSON.stringify(Array.from({ length: n }, (_, i) => `Mock option ${i + 1}.`));
  }
  return 'Mock generated text.';
}
