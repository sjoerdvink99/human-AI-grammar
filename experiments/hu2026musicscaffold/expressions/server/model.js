// The single provider boundary for every model step. Swap the body of
// `callModel` to use another provider; everything else stays the same.
import { spawn } from 'node:child_process';

// Distinct model roles from the design: model_1, model_2, model_3.
export const MODEL_ROLES = {
  model_1: {
    model: process.env.MODEL_1 || 'sonnet',
    system: 'You are a music producer\'s assistant who turns musical ideas into precise, structured production plans. You answer only with the requested JSON.',
  },
  model_2: {
    model: process.env.MODEL_2 || 'haiku',
    system: 'You are a music retrieval model. Given a target description and a library of symbolic patterns, you choose the single closest pattern. You answer only with the requested JSON.',
  },
  model_3: {
    model: process.env.MODEL_3 || 'sonnet',
    system: 'You are a composer who writes complete pieces in the MSK symbolic music language. You extend a short sketch into a full arrangement while keeping its identity. You answer only with the requested JSON.',
  },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * Call a model role with a prompt and a JSON schema. Returns parsed JSON.
 * @param {'model_1'|'model_2'|'model_3'} role
 * @param {string} prompt
 * @param {object} schema JSON Schema for structured output
 */
export async function callModel(role, prompt, schema) {
  if (process.env.MOCK_MODEL) return (await import('./mockModel.js')).mockModel(role, prompt, schema);
  const cfg = MODEL_ROLES[role];
  if (!cfg) throw new Error(`Unknown model role ${role}`);
  const args = [
    '-p', '--output-format', 'json', '--model', cfg.model, '--tools', '',
    '--system-prompt', cfg.system, '--json-schema', JSON.stringify(schema),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${role} timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });
  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error(`Model returned non-JSON envelope: ${stdout.slice(0, 300)}`); }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  if (envelope.structured_output && typeof envelope.structured_output === 'object') return envelope.structured_output;
  return extractJson(envelope.result);
}

export function extractJson(text) {
  const s = String(text ?? '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```$/, '');
  try { return JSON.parse(s); } catch { /* fall through */ }
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
  throw new Error(`Could not parse model JSON: ${s.slice(0, 200)}`);
}
