// The single provider function for every model step in the design.
// model_1 = language model of the initial version (V1)
// model_2 = language model of the redesigned version (V2)
// Swap the provider by replacing `callModel` only.
import { spawn } from 'node:child_process';

export const MODEL_CONFIG = {
  model_1: { model: process.env.MODEL_1 || 'haiku', effort: process.env.MODEL_1_EFFORT || 'low' },
  model_2: { model: process.env.MODEL_2 || 'sonnet', effort: process.env.MODEL_2_EFFORT || 'low' },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {object} opts
 * @param {'model_1'|'model_2'} opts.actor
 * @param {string} opts.system  system prompt
 * @param {string} opts.prompt  user prompt
 * @param {object} opts.schema  JSON schema for structured output
 * @returns {Promise<object>} validated-by-schema structured output
 */
export async function callModel({ actor, system, prompt, schema }) {
  if (process.env.MOCK_MODEL) {
    const { mockModel } = await import('./mock.js');
    return mockModel({ actor, system, prompt, schema });
  }
  const cfg = MODEL_CONFIG[actor];
  if (!cfg) throw new Error(`Unknown model actor ${actor}`);
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--model', cfg.model,
    '--system-prompt', system,
    '--json-schema', JSON.stringify(schema),
    '--tools', '',
    '--no-session-persistence',
    '--strict-mcp-config',
  ];
  if (cfg.effort) args.push('--effort', cfg.effort);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const out = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout) return reject(new Error(`claude exited ${code}: ${stderr.slice(0, 500)}`));
      resolve(stdout);
    });
  });

  let envelope;
  try { envelope = JSON.parse(out); } catch { throw new Error('Model returned non-JSON envelope'); }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  let data = envelope.structured_output;
  if (!data && typeof envelope.result === 'string') {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) data = JSON.parse(m[0]);
  }
  if (!data || typeof data !== 'object') throw new Error('Model returned no structured output');
  return data;
}
