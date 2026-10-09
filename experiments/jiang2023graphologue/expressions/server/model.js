// @ts-check
// The single model provider function. Every [model ...] step goes through callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap the body to use another provider.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const MODEL = process.env.SYSTEMX_MODEL || ''; // empty = CLI default
const TIMEOUT_MS = Number(process.env.SYSTEMX_MODEL_TIMEOUT_MS || 180000);

/**
 * @param {{system:string, prompt:string}} input
 * @returns {Promise<string>} the model's text output
 */
export async function callModel({ system, prompt }) {
  const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence', '--system-prompt', system];
  if (MODEL) args.push('--model', MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error || typeof parsed.result !== 'string') {
          reject(new Error(`Model error: ${parsed.result ?? parsed.subtype ?? 'unknown'}`));
        } else resolve(parsed.result);
      } catch {
        reject(new Error(`Model CLI exited with ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
