// The single provider boundary for every `[model …]` step in the design.
// Swap the provider by replacing `callModel` (or setting MODEL_PROVIDER).
import { spawn } from 'node:child_process';

const DEFAULT_MODEL = process.env.MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * Call the language model once.
 * @param {{system: string, prompt: string, model?: string}} req
 * @returns {Promise<string>} the model's text response
 */
export async function callModel({ system, prompt, model }) {
  const provider = process.env.MODEL_PROVIDER || 'claude-cli';
  if (provider === 'claude-cli') return callClaudeCli({ system, prompt, model: model || DEFAULT_MODEL });
  throw new Error(`Unknown MODEL_PROVIDER: ${provider}`);
}

function callClaudeCli({ system, prompt, model }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p',
      '--output-format', 'json',
      '--model', model,
      '--system-prompt', system,
      '--tools', '',
      '--no-session-persistence',
    ];
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS} ms`));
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
        return reject(new Error(`claude CLI exited ${code} without JSON output: ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`claude CLI error: ${parsed.result || parsed.subtype || 'unknown'}`));
      }
      resolve(parsed.result);
    });
    child.stdin.end(prompt);
  });
}
