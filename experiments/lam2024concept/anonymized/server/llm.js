// Single provider boundary for every model step in the design.
// Swap callModel() to change provider; nothing else calls the CLI.
import { spawn } from 'node:child_process';
import os from 'node:os';

// Distinct model roles from the design (model_1, model_2, model_4) get separate configs.
// model_3 (translate -> embeddings) lives in embed.js because the CLI has no embedding endpoint.
export const MODEL_ROLES = {
  model_1: process.env.MODEL_1 || 'haiku',   // extract, summarize, evaluate (score)
  model_2: process.env.MODEL_2 || 'sonnet',  // synthesize concepts
  model_4: process.env.MODEL_4 || 'haiku',   // merge / split concepts
};

const MAX_CONCURRENCY = Number(process.env.LLM_CONCURRENCY || 4);
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS || 180000);
let active = 0;
const queue = [];

function acquire() {
  return new Promise((resolve) => {
    const tryRun = () => {
      if (active < MAX_CONCURRENCY) { active++; resolve(); } else queue.push(tryRun);
    };
    tryRun();
  });
}
function release() {
  active--;
  const next = queue.shift();
  if (next) next();
}

function runClaude(prompt, { model, system }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--tools', '', '--model', model];
    if (system) args.push('--system-prompt', system);
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`claude error: ${envelope.result}`));
        resolve(String(envelope.result ?? ''));
      } catch (e) {
        reject(new Error(`could not parse CLI envelope: ${e.message}`));
      }
    });
    child.stdin.end(prompt);
  });
}

let provider = runClaude;
/** Replace the transport (used by tests, or to plug in another provider). */
export function setProvider(fn) { provider = fn || runClaude; }

/** Pull the first JSON object/array out of a model reply (tolerates code fences and prose). */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(body.slice(start, i + 1));
  }
  throw new Error('unterminated JSON in model output');
}

/**
 * callModel — the one swappable provider function.
 * @param {object} o
 * @param {'model_1'|'model_2'|'model_4'} o.role  design actor
 * @param {string} o.system   system prompt
 * @param {string} o.prompt   user prompt (built only from the preceding state's representations)
 * @param {(v:any)=>any} [o.validate] throws if output violates the representation's schema; returns cleaned value
 * @returns {Promise<any>} parsed + validated JSON
 */
export async function callModel({ role, system, prompt, validate = (v) => v, retries = 1 }) {
  const model = MODEL_ROLES[role] || MODEL_ROLES.model_1;
  await acquire();
  try {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const text = await provider(prompt, { model, system, role });
        return validate(extractJson(text));
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  } finally {
    release();
  }
}
