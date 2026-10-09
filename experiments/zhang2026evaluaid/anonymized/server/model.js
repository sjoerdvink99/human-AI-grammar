// The single model-provider function. Every model step in the design goes
// through callModel(); swap this file to change provider.
import { spawn } from 'node:child_process';

// Distinct model roles from the design: model_1 and model_2.
export const MODEL_CONFIG = {
  model_1: { model: process.env.MODEL_1 || 'sonnet', timeoutMs: 240_000 },
  model_2: { model: process.env.MODEL_2 || 'haiku', timeoutMs: 180_000 },
};

/**
 * Call a model and return validated structured output.
 * @param {object} opts
 * @param {'model_1'|'model_2'} opts.role
 * @param {string} opts.system   system prompt for this operation
 * @param {string} opts.prompt   user prompt built from the preceding state
 * @param {object} opts.schema   JSON schema of the expected output
 * @returns {Promise<any>}
 */
export async function callModel({ role, system, prompt, schema }) {
  if (process.env.MOCK_MODEL) {
    const mock = await import('./mock.js');
    return mock.mockResponse({ role, system, prompt, schema });
  }
  const cfg = MODEL_CONFIG[role];
  if (!cfg) throw new Error(`Unknown model role ${role}`);
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--model', cfg.model,
    '--system-prompt', system,
    '--json-schema', JSON.stringify(schema),
    '--tools', '',
    '--no-session-persistence',
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${role} timed out`)); }, cfg.timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 800)));
      else resolve(out);
    });
  });
  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('Model returned non-JSON envelope'); }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  if (envelope.structured_output) return envelope.structured_output;
  // Fallback: parse JSON from the text result.
  const text = String(envelope.result || '');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Model returned no JSON');
  return JSON.parse(m[0]);
}
