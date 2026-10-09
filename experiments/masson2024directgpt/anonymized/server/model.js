// The single model-provider function. Every [model …] step in the design goes through callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`), started with the
// CLAUDECODE environment variable removed. Swap this function to change provider.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {{system: string, prompt: string}} req
 * @returns {Promise<string>} the model's text reply
 */
export function callModel({ system, prompt }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--system-prompt', system,
    '--tools', '',
    '--no-session-persistence',
  ];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  return new Promise((resolve, reject) => {
    // Run from a neutral directory so no project CLAUDE.md is pulled into the context.
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: tmpdir() });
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
        return reject(new Error(`Model CLI returned non-JSON output (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`Model error: ${parsed.result || parsed.subtype || 'unknown'}`));
      }
      resolve(parsed.result);
    });
    child.stdin.end(prompt);
  });
}
