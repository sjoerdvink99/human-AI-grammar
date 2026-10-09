// model_1 provider. Every language-model step in the app calls callModel().
// To swap providers (e.g. the Anthropic API), replace the body of this function.
import { spawn } from 'node:child_process';
import os from 'node:os';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.system   system prompt (role/configuration of the model)
 * @param {string} opts.prompt   user prompt, built only from the representations of the preceding state
 * @param {object} opts.schema   JSON schema for the structured output
 * @param {string} [opts.model]  optional model alias
 * @returns {Promise<object>} the structured output
 */
export async function callModel({ system, prompt, schema, model }) {
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--system-prompt', system,
    '--tools', '',
    '--json-schema', JSON.stringify(schema),
  ];
  const m = model || process.env.CLAUDE_MODEL;
  if (m) args.push('--model', m);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('Model returned non-JSON envelope'); }
  if (envelope.is_error) throw new Error(`Model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output && typeof envelope.structured_output === 'object') return envelope.structured_output;
  // Fallback: parse the JSON from the text result.
  const text = String(envelope.result || '');
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Model returned no JSON');
  return JSON.parse(match[0]);
}
