// Model provider. Every model step in the design goes through callModel(),
// so the provider can be swapped by replacing this one function.
import { spawn } from 'node:child_process';

// Distinct model roles from the design (model_1 … model_7), each with its own configuration.
export const MODEL_ROLES = {
  model_1: { name: 'visual labeller', model: process.env.MODEL_FAST || 'haiku' },
  model_2: { name: 'speech-moment classifier', model: process.env.MODEL_FAST || 'haiku' },
  model_3: { name: 'ambient-sound classifier', model: process.env.MODEL_FAST || 'haiku' },
  model_4: { name: 'speech transcriber', model: null }, // see models.js: browser speech recognition passthrough
  model_5: { name: 'photo captioner', model: process.env.MODEL_MAIN || 'sonnet' },
  model_6: { name: 'journal writer', model: process.env.MODEL_MAIN || 'sonnet' },
  model_7: { name: 'onboarding assistant', model: process.env.MODEL_MAIN || 'sonnet' },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * Call a model with a prompt and a JSON schema and return the validated structured output.
 * @param {object} opts
 * @param {keyof MODEL_ROLES} opts.role
 * @param {string} opts.system   system prompt for this operation
 * @param {string} opts.prompt   user prompt, built from the representations in the preceding state
 * @param {object} opts.schema   JSON schema for the output
 * @param {string[]} [opts.images] absolute paths of image files the model may read
 */
export async function callModel({ role, system, prompt, schema, images = [] }) {
  const cfg = MODEL_ROLES[role];
  if (!cfg || !cfg.model) throw new Error(`No model configured for ${role}`);
  if (process.env.MOCK_MODELS === '1') return mockOutput(schema);

  const args = ['-p', '--output-format', 'json', '--no-session-persistence',
    '--model', cfg.model, '--system-prompt', system, '--json-schema', JSON.stringify(schema)];
  let fullPrompt = prompt;
  if (images.length) {
    const dirs = [...new Set(images.map((p) => p.replace(/\/[^/]+$/, '')))];
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', ...dirs);
    fullPrompt += `\n\nUse the Read tool to look at these image file(s) first:\n${images.join('\n')}`;
  } else {
    args.push('--tools', '');
  }

  const env = { ...process.env };
  delete env.CLAUDECODE;
  const started = Date.now();
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${role} timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(fullPrompt);
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error(`${role}: unparseable CLI output`); }
  if (envelope.is_error) throw new Error(`${role}: ${envelope.result || 'model error'}`);
  let out = envelope.structured_output;
  if (out == null) {
    const m = String(envelope.result || '').match(/\{[\s\S]*\}/);
    if (!m) throw new Error(`${role}: no JSON in output`);
    out = JSON.parse(m[0]);
  }
  console.log(`[${role}] ${cfg.name} ${Date.now() - started}ms`);
  return out;
}

// Deterministic stand-in used by tests (MOCK_MODELS=1); fills a schema with placeholder values.
function mockOutput(schema) {
  const fill = (s, key = 'x') => {
    if (s.enum) return s.enum[0];
    switch (s.type) {
      case 'object': return Object.fromEntries(Object.entries(s.properties || {}).map(([k, v]) => [k, fill(v, k)]));
      case 'array': return Array.from({ length: Math.max(s.minItems || 0, 2) }, (_, i) => fill(s.items, `${key}${i}`));
      case 'number': case 'integer': return 0;
      case 'boolean': return false;
      default: return `mock ${key}`;
    }
  };
  return fill(schema);
}
