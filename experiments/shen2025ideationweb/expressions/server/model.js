// The single model-provider boundary. Every model step in the app (model_1, model_2)
// goes through callModel(). To switch provider, replace this function's body.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {object} opts
 * @param {string} opts.system  system prompt (the model role)
 * @param {string} opts.prompt  user prompt (built only from the preceding state)
 * @param {object} opts.schema  JSON Schema for the structured output
 * @param {string} [opts.model] optional model alias
 * @returns {Promise<object>} the parsed structured output
 */
export async function callModel({ system, prompt, schema, model }) {
  if (globalThis.__modelStub) return globalThis.__modelStub({ system, prompt, schema, model });

  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', system,
    '--tools', '',
    '--no-session-persistence',
  ];
  if (model || process.env.CLAUDE_MODEL) args.push('--model', model || process.env.CLAUDE_MODEL);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS / 1000}s`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Could not start '${CLAUDE_BIN}': ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with code ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`Could not parse claude output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  if (envelope.structured_output && typeof envelope.structured_output === 'object') {
    return envelope.structured_output;
  }
  // Fallback: pull a JSON object out of the text result.
  const text = String(envelope.result || '');
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Model returned no JSON output.');
  return JSON.parse(match[0]);
}
