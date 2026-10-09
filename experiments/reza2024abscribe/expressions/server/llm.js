// Single model-provider boundary. Swap the body of callModel() to change provider.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || ''; // empty = CLI default
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 120000);

/**
 * Call the language model once.
 * @param {{system: string, prompt: string}} req
 * @returns {Promise<string>} the model's text reply
 */
export function callModel({ system, prompt }) {
  if (process.env.MOCK_MODEL) return Promise.resolve(mockReply(system, prompt));
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', system];
  if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL);
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch {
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

function mockReply(system, prompt) {
  if (system.includes('button label')) return '{"label":"Mock label"}';
  if (system.includes('rewrite')) return '{"text":"[mock rewrite] ' + (prompt.match(/<target>\n([\s\S]*?)\n<\/target>/)?.[1] ?? '') + '"}';
  return '{"text":"[mock draft] The quick brown fox jumps over the lazy dog."}';
}
