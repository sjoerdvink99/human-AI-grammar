// The single model boundary. Every [model …] step in the design goes through callModel().
// Swap providers by changing this file (or MODEL_PROVIDER=mock for tests/offline demos).
import { spawn } from 'node:child_process';
import { mockModel } from './mock.js';

const MODEL = process.env.CLAUDE_MODEL || 'haiku';
const MAX_PARALLEL = Number(process.env.MODEL_CONCURRENCY || 4);
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

let active = 0;
const queue = [];
function acquire() {
  return new Promise((res) => {
    if (active < MAX_PARALLEL) { active++; res(); } else queue.push(res);
  });
}
function release() {
  active--;
  const next = queue.shift();
  if (next) { active++; next(); }
}

function claudeCli(prompt, system) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--model', MODEL, '--tools', '',
      '--no-session-persistence', '--system-prompt', system];
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model timeout')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`claude error: ${parsed.result || parsed.subtype}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(prompt);
  });
}

/**
 * callModel(prompt, {system}) -> Promise<string>
 * The only place a language model is invoked.
 */
export async function callModel(prompt, { system = 'You are a helpful assistant.' } = {}) {
  if (process.env.MODEL_PROVIDER === 'mock') return mockModel(prompt, system);
  await acquire();
  try { return await claudeCli(prompt, system); } finally { release(); }
}

/** Extract the first JSON value from model text. */
export function extractJSON(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = fenced ? fenced[1] : text;
  const start = src.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = src[start], close = open === '[' ? ']' : '}';
  const end = src.lastIndexOf(close);
  return JSON.parse(src.slice(start, end + 1));
}

/** Call the model expecting JSON; validate(value) must return the cleaned value or throw. Retries once. */
export async function callModelJSON(prompt, validate, opts = {}) {
  const system = (opts.system || '') + '\nRespond with JSON only, no prose and no code fences.';
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await callModel(attempt ? prompt + `\n\nYour previous answer was invalid (${lastErr.message}). Return valid JSON exactly in the requested shape.` : prompt, { system });
      return validate(extractJSON(text));
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}
