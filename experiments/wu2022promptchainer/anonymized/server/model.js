// The single provider boundary. Every model step in the app goes through callModel().
// Swap the body of `provider` to use a different backend (e.g. an HTTP API).
import { spawn } from 'node:child_process';

// Distinct model roles from the design: model_1 (general chain LLM) and model_2 (a separate judge).
export const MODEL_ROLES = {
  model_1: {
    model: process.env.MODEL_1 || undefined,
    system:
      'You are one step inside an LLM chain. Do exactly the task described in the prompt. ' +
      'Return only the requested output, with no preamble, explanation, or markdown fences.',
  },
  model_2: {
    model: process.env.MODEL_2 || 'haiku',
    system:
      'You are an independent, strict judge model. You classify text into one of the given ' +
      'categories. You never write anything except the requested output.',
  },
};

const TIMEOUT_MS = 180_000;

function provider({ system, prompt, model }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence', '--system-prompt', system];
    if (model) args.push('--model', model);
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(parsed.result || 'model error'));
        resolve(String(parsed.result ?? '').trim());
      } catch {
        reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.write(prompt);
    child.stdin.end();
  });
}

// Limit concurrent CLI processes.
let active = 0;
const queue = [];
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY || 4);
function acquire() {
  if (active < MAX_CONCURRENT) { active++; return Promise.resolve(); }
  return new Promise((r) => queue.push(r));
}
function release() {
  const next = queue.shift();
  if (next) next(); else active--;
}

/**
 * callModel({ role, prompt, system? }) -> Promise<string>
 * role: 'model_1' | 'model_2'
 */
export async function callModel({ role = 'model_1', prompt, system }) {
  const cfg = MODEL_ROLES[role] || MODEL_ROLES.model_1;
  await acquire();
  try {
    return await provider({ system: system ? `${cfg.system}\n\n${system}` : cfg.system, prompt, model: cfg.model });
  } finally {
    release();
  }
}
