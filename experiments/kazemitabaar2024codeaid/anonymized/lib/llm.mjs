// The single model-call function. Swap the provider here.
// Every [model op] in the design goes through callModel().
import { spawn } from 'node:child_process';

const SYSTEM = {
  // model_2: the direct assistant (processes 1–14)
  model_2:
    'You are a programming assistant for students learning Python. Answer directly and correctly. ' +
    'Keep explanations short and friendly. Code you show must be short, idiomatic Python 3.',
  // model_1: the tutor (processes 15–23)
  model_1:
    'You are a patient programming tutor for students learning Python. Help students understand concepts ' +
    'and reason on their own. Never hand over a complete solution to the student\'s own task; ' +
    'small illustrative examples of general concepts are fine.',
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * Call a model role with a prompt and a JSON schema; returns the validated object.
 * @param {{role:'model_1'|'model_2', prompt:string, schema:object}} opts
 */
export async function callModel({ role, prompt, schema }) {
  if (process.env.MOCK_MODEL) return mockResponse(schema);
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', SYSTEM[role] || SYSTEM.model_2,
    '--tools', '',
    '--no-session-persistence',
  ];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 400)}`));
      else resolve(out);
    });
  });
  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('model returned non-JSON envelope'); }
  if (envelope.is_error) throw new Error(`model error: ${envelope.result || envelope.subtype}`);
  let data = envelope.structured_output;
  if (!data && typeof envelope.result === 'string') {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) try { data = JSON.parse(m[0]); } catch { /* fallthrough */ }
  }
  validate(data, schema);
  return data;
}

/** Minimal schema validation for the subset of JSON Schema we use. */
export function validate(value, schema, path = '$') {
  const fail = (msg) => { throw new Error(`invalid model output at ${path}: ${msg}`); };
  if (schema.type === 'object') {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail('expected object');
    for (const k of schema.required || []) if (!(k in value)) fail(`missing ${k}`);
    for (const [k, s] of Object.entries(schema.properties || {})) if (k in value) validate(value[k], s, `${path}.${k}`);
  } else if (schema.type === 'array') {
    if (!Array.isArray(value)) fail('expected array');
    value.forEach((v, i) => validate(v, schema.items || {}, `${path}[${i}]`));
  } else if (schema.type === 'string') {
    if (typeof value !== 'string') fail('expected string');
    if (schema.enum && !schema.enum.includes(value)) fail(`not one of ${schema.enum}`);
  } else if (schema.type === 'integer') {
    if (!Number.isInteger(value)) fail('expected integer');
  }
}

function mockResponse(schema) {
  const make = (s, key = '') => {
    if (s.type === 'object') return Object.fromEntries(Object.entries(s.properties).map(([k, v]) => [k, make(v, k)]));
    if (key === 'keywords') return ['len', 'print'];
    if (s.type === 'array') return [make(s.items, key), make(s.items, key)];
    if (s.type === 'integer') return 1;
    if (s.enum) return s.enum[0];
    if (/annotated/.test(key)) return 'total = 0  #> start at zero\nfor x in [1, 2, 3]:\n    total += x  #> add each item\nprint(total)';
    if (/code|example|pseudo/i.test(key)) return 'total = 0\nfor x in [1, 2, 3]:\n    total += x  # [2] add each item\nprint(total)';
    if (/explanation_text|line_text/i.test(key)) return 'Sets up a running total.\nLine 1: start the total at zero.\nLine 2: loop over items.\nLine 3: add each item.\nLine 4: print it.';
    if (/answer/.test(key)) return 'Mock answer paragraph.\n\n- first key point\n- second key point';
    return `mock ${key}`;
  };
  return make(schema);
}
