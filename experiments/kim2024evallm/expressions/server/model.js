// The single provider function for every model step in the design.
// Swap the body of `callModel` to change provider (e.g. to the Anthropic API).
import { spawn } from 'node:child_process';

// Distinct model roles from the design: model_1 generator, model_2 evaluator,
// model_3 embedder (translate text -> numeric), model_4 alternative evaluator.
export const MODEL_ROLES = {
  generator: process.env.GENERATOR_MODEL || 'sonnet', // model_1
  evaluator: process.env.EVALUATOR_MODEL || 'sonnet', // model_2
  embedder: process.env.EMBEDDER_MODEL || 'haiku', // model_3
  alt_evaluator: process.env.ALT_EVALUATOR_MODEL || 'haiku', // model_4
};

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY || 4);
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);
let active = 0;
const queue = [];

function acquire() {
  return new Promise((resolve) => {
    if (active < MAX_CONCURRENT) { active++; resolve(); } else queue.push(resolve);
  });
}
function release() {
  const next = queue.shift();
  if (next) next(); else active--;
}

function runCli(args, stdin) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: process.env.MODEL_CWD || '/tmp' });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      resolve(out);
    });
    child.stdin.end(stdin);
  });
}

/**
 * Call a model.
 * @param {object} o
 * @param {'generator'|'evaluator'|'embedder'|'alt_evaluator'} o.role
 * @param {string} o.system   system prompt
 * @param {string} o.prompt   user prompt
 * @param {object} [o.schema] JSON schema; when given, returns the parsed object
 * @param {string} [o.model]  override model alias
 * @returns {Promise<string|object>}
 */
export async function callModel({ role, system, prompt, schema, model }) {
  if (process.env.MOCK_MODEL) return (await import('./mockModel.js')).mockModel({ role, system, prompt, schema });
  const args = ['-p', '--output-format', 'json', '--model', model || MODEL_ROLES[role] || 'sonnet',
    '--tools', '', '--system-prompt', system || 'You are a helpful assistant.'];
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  await acquire();
  try {
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const raw = await runCli(args, prompt);
        const env = JSON.parse(raw);
        if (env.is_error) throw new Error(`model error: ${String(env.result).slice(0, 300)}`);
        if (!schema) return String(env.result ?? '').trim();
        if (env.structured_output && typeof env.structured_output === 'object') return env.structured_output;
        return extractJson(env.result);
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  } finally { release(); }
}

export function extractJson(text) {
  const s = String(text ?? '');
  try { return JSON.parse(s); } catch { /* fall through */ }
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (m) return JSON.parse(m[1]);
  const start = s.indexOf('{'), end = s.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(s.slice(start, end + 1));
  throw new Error('model did not return JSON');
}
