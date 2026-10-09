// The single swappable model provider.
// Every model step (model_1 = language model, model_2 = text-to-image stand-in) goes through callModel().
import { spawn } from 'node:child_process';

const CONFIG = {
  model_1: { model: process.env.MODEL_1 || '', timeoutMs: 180_000 },
  model_2: { model: process.env.MODEL_2 || '', timeoutMs: 300_000 },
};

/**
 * Call a model and return its structured output.
 * @param {object} opts
 * @param {'model_1'|'model_2'} opts.actor   which model role
 * @param {string} opts.system               role / system prompt
 * @param {string} opts.prompt               user prompt (built only from the preceding state)
 * @param {object} opts.schema               JSON schema of the expected output
 * @returns {Promise<object>}
 */
export async function callModel({ actor, system, prompt, schema }) {
  if (process.env.MOCK_MODELS === '1') return mockModel({ actor, schema, prompt });
  const cfg = CONFIG[actor] || CONFIG.model_1;
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', system,
  ];
  if (cfg.model) args.push('--model', cfg.model);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const stdout = await run('claude', args, env, cfg.timeoutMs);
  return parseCliOutput(stdout);
}

export function parseCliOutput(stdout) {
  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('Model CLI returned non-JSON output'); }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  if (envelope.structured_output && typeof envelope.structured_output === 'object') return envelope.structured_output;
  const text = String(envelope.result ?? '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('Model returned no JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

function run(cmd, args, env, timeoutMs) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
}

// Deterministic offline stand-in used by tests and MOCK_MODELS=1 demos.
function mockModel({ actor, schema }) {
  const fill = (s, key = 'x') => {
    if (s.type === 'object') return Object.fromEntries(Object.entries(s.properties || {}).map(([k, v]) => [k, fill(v, k)]));
    if (s.type === 'array') return Array.from({ length: Math.max(s.minItems || 4, 4) }, (_, i) => fill(s.items, `${key}${i}`));
    if (s.enum) return s.enum[0];
    if (s.type === 'boolean') return true;
    if (s.type === 'number' || s.type === 'integer') return 1;
    if (key === 'svg') return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#cde"/><circle cx="256" cy="256" r="120" fill="#fd8"/></svg>';
    return `Mock ${key} from ${actor}. `.repeat(["title", "text", "caption", "replaces"].includes(key) ? 1 : 6).trim();
  };
  return fill(schema);
}
