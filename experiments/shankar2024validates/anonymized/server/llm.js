// Single provider boundary for every model step. Swap the body of callModel()
// to use a different provider; all callers pass {role, system, prompt, schema}.
import { spawn } from 'node:child_process';

const MODELS = {
  model_1: process.env.MODEL_1 || 'sonnet', // criteria suggester (P1)
  model_2: process.env.MODEL_2 || 'sonnet', // candidate implementation generator (P4, P5)
  model_3: process.env.MODEL_3 || 'haiku', // LLM judge (P5)
};
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY || 4);

let active = 0;
const waiting = [];
async function acquire() {
  if (active < MAX_CONCURRENT) { active++; return; }
  await new Promise((r) => waiting.push(r));
  active++;
}
function release() {
  active--;
  const next = waiting.shift();
  if (next) next();
}

/**
 * Call a model and return a JSON object that conforms to `schema`.
 * @param {{role:'model_1'|'model_2'|'model_3', system:string, prompt:string, schema:object}} args
 * @returns {Promise<any>}
 */
export async function callModel({ role, system, prompt, schema }) {
  if (process.env.MOCK_MODEL) return mockModel({ role, prompt, schema });
  await acquire();
  try {
    return await runClaude({ model: MODELS[role] || 'sonnet', system, prompt, schema });
  } finally {
    release();
  }
}

function runClaude({ model, system, prompt, schema }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p', '--output-format', 'json', '--model', model,
      '--tools', '', '--system-prompt', system,
      '--json-schema', JSON.stringify(schema),
    ];
    const child = spawn('claude', args, { env, cwd: process.env.MODEL_CWD || '/tmp', stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`Model error: ${env.result || env.subtype}`));
        if (env.structured_output) return resolve(env.structured_output);
        return resolve(extractJson(env.result));
      } catch (e) {
        reject(new Error(`Model call failed (exit ${code}): ${err.slice(0, 400) || out.slice(0, 400) || e.message}`));
      }
    });
    child.stdin.end(prompt);
  });
}

export function extractJson(text) {
  if (typeof text !== 'string') throw new Error('No text in model result');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model result');
  return JSON.parse(body.slice(start));
}

// Deterministic stand-in used by tests and offline demos (MOCK_MODEL=1).
function mockModel({ role, prompt, schema }) {
  const props = schema.properties || {};
  if (props.criteria) {
    return { criteria: [
      { name: 'Concise', description: 'The response is at most two sentences.', implementation: 'code' },
      { name: 'Polite tone', description: 'The response is courteous.', implementation: 'llm' },
    ] };
  }
  if (props.assertions) {
    return { assertions: [
      { code: 'function assertion(input, output) { return output.split(/[.!?]+\\s/).filter(Boolean).length <= 2; }', rationale: 'sentence count' },
      { code: 'function assertion(input, output) { return output.length < 200; }', rationale: 'length proxy' },
    ] };
  }
  if (props.judgePrompts) {
    return { judgePrompts: [
      { prompt: 'Is the response polite? Answer pass or fail.' },
      { prompt: 'Does the response avoid rude or curt language?' },
    ] };
  }
  if (props.verdicts) {
    const ids = [...prompt.matchAll(/<output id="([^"]+)">/g)].map((m) => m[1]);
    return { verdicts: ids.map((id, i) => ({ outputId: id, pass: i % 3 !== 0, reason: 'mock' })) };
  }
  throw new Error(`mock: unknown schema for ${role}`);
}
