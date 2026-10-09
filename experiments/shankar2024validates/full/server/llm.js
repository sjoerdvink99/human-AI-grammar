// Single provider boundary for every model step (model_1, model_2, model_3).
// Swap the body of callModel() to use another provider; nothing else calls a model directly.
import { spawn } from 'node:child_process';

export const MODELS = {
  model_1: process.env.MODEL_1 || 'sonnet', // criteria inference
  model_2: process.env.MODEL_2 || 'sonnet', // assertion / grader-prompt synthesis
  model_3: process.env.MODEL_3 || 'haiku',  // evaluator LLM applying grader prompts
};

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
 * Call a language model and return its text reply.
 * @param {{role: 'model_1'|'model_2'|'model_3', system: string, prompt: string, timeoutMs?: number}} req
 * @returns {Promise<string>}
 */
export async function callModel({ role, system, prompt, timeoutMs = 180000 }) {
  if (process.env.MOCK_MODEL) return mockModel({ role, system, prompt });
  await acquire();
  try {
    return await new Promise((resolve, reject) => {
      const env = { ...process.env };
      delete env.CLAUDECODE;
      const args = [
        '-p', '--output-format', 'json',
        '--tools', '',
        '--no-session-persistence',
        '--model', MODELS[role] || 'sonnet',
        '--system-prompt', system,
      ];
      const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '', err = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, timeoutMs);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        try {
          const parsed = JSON.parse(out);
          if (parsed.is_error) return reject(new Error(String(parsed.result || 'model error')));
          resolve(String(parsed.result ?? ''));
        } catch {
          reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
        }
      });
      child.stdin.end(prompt);
    });
  } finally {
    release();
  }
}

/** Extract the first JSON object or array from a model reply (tolerates code fences and prose). */
export function parseJSONReply(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  try { return JSON.parse(body.trim()); } catch { /* fall through */ }
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model reply');
  const open = body[start], close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(body.slice(start, i + 1));
  }
  throw new Error('unterminated JSON in model reply');
}

/** Deterministic stand-in used by tests and by MOCK_MODEL=1 demo runs. */
function mockModel({ role, prompt }) {
  if (role === 'model_1') {
    return JSON.stringify({ criteria: [
      { name: 'Concise', description: 'Output is at most 50 words.', evaluator: 'code' },
      { name: 'Friendly tone', description: 'Output is friendly and polite.', evaluator: 'llm' },
    ] });
  }
  if (role === 'model_2' && prompt.includes('Python')) {
    return JSON.stringify({ candidates: [
      'def assertion(output: str, inputs: dict) -> bool:\n    return len(output.split()) <= 50',
      'def assertion(output: str, inputs: dict) -> bool:\n    return len(output) < 300',
    ] });
  }
  if (role === 'model_2') return JSON.stringify({ candidates: ['Is the response friendly in tone?', 'Is the response polite and warm?'] });
  const ids = [...prompt.matchAll(/"id":\s*"([^"]+)"/g)].map((m) => m[1]);
  return JSON.stringify({ verdicts: ids.map((id, i) => ({ id, pass: i % 3 !== 0 })) });
}
