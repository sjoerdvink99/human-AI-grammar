// The single model-provider boundary. Every [model …] step in the design goes through
// callModel(). To swap providers, replace the body of this function.
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} args
 * @param {string} args.system  system prompt for this model role
 * @param {string} args.prompt  user prompt composed from the preceding state
 * @returns {Promise<string>} the model's text output
 */
export function callModel({ system, prompt }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const cliArgs = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', system];
  if (process.env.CLAUDE_MODEL) cliArgs.push('--model', process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', cliArgs, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS / 1000}s`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`Could not start claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`Model error: ${parsed.result || parsed.subtype || 'unknown'}`));
      }
      resolve(parsed.result);
    });
    child.stdin.end(prompt);
  });
}
