// The single provider boundary for every [model …] step in the design.
// Swap the body of callModel() to change provider (e.g. the Anthropic API).
import { spawn } from 'node:child_process';

export const MODEL_ROLES = {
  // model_1: analyst / writer — extraction, prompt writing, style specs, icon SVG
  model_1: { model: process.env.MODEL_1 || 'sonnet' },
  // model_2: illustrator — decorative illustrations from the style spec
  model_2: { model: process.env.MODEL_2 || 'sonnet' },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * Call a model and return validated structured output.
 * @param {object} opts
 * @param {'model_1'|'model_2'} opts.role
 * @param {string} opts.system   system prompt for this operation
 * @param {string} opts.prompt   user prompt (built only from the preceding state)
 * @param {object} opts.schema   JSON schema for the output
 * @returns {Promise<object>}
 */
export async function callModel({ role, system, prompt, schema }) {
  const cfg = MODEL_ROLES[role];
  if (!cfg) throw new Error(`Unknown model role ${role}`);
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', cfg.model,
    '--tools', '',
    '--system-prompt', system,
    '--json-schema', JSON.stringify(schema),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS / 1000}s`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });

  let envelope;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error('Could not parse claude CLI output');
  }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  if (envelope.structured_output) return envelope.structured_output;
  // Fallback: parse JSON from the text result.
  const text = String(envelope.result || '');
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Model returned no JSON');
  return JSON.parse(match[0]);
}
