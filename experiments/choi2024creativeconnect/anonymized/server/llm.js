// The single provider boundary. Every model step in the design goes through callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, reimplement runProvider() only.
import { spawn } from 'node:child_process';

const DEFAULT_MODELS = {
  model_1: 'sonnet', model_2: 'sonnet', model_3: 'sonnet',
  model_4: 'sonnet', model_5: 'sonnet', model_6: 'haiku',
};
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY || 4);

let active = 0;
const queue = [];
async function withSlot(fn) {
  if (active >= MAX_CONCURRENT) await new Promise((r) => queue.push(r));
  active++;
  try { return await fn(); } finally { active--; const next = queue.shift(); if (next) next(); }
}

function modelFor(role) {
  const key = `MODEL_${role.split('_')[1]}`;
  return process.env[key] || process.env.CLAUDE_MODEL || DEFAULT_MODELS[role] || 'sonnet';
}

function runProvider({ prompt, model, cwd, allowRead }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--model', model];
    if (allowRead) args.push('--allowedTools', 'Read');
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { cwd: cwd || process.cwd(), env });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result || parsed.subtype}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start], close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Call a model role.
 * @param {object} o
 * @param {string} o.role        design actor, e.g. 'model_4'
 * @param {string} o.prompt
 * @param {string[]} [o.images]  file names (relative to cwd) the model may Read
 * @param {string} [o.cwd]
 * @param {'json'|'text'} [o.format]
 * @param {(v:any)=>any} [o.validate] throws on invalid output; returns the cleaned value
 */
export async function callModel({ role, prompt, images = [], cwd, format = 'json', validate = (v) => v }) {
  let fullPrompt = prompt;
  if (images.length) {
    fullPrompt = `First use the Read tool to view these image file(s) in the current directory: ${images.map((i) => `./${i}`).join(', ')}.\n\n${prompt}`;
  }
  if (format === 'json') fullPrompt += '\n\nRespond with ONLY the JSON, no prose, no code fences.';
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await withSlot(() => runProvider({ prompt: fullPrompt, model: modelFor(role), cwd, allowRead: images.length > 0 }));
      const value = format === 'json' ? extractJson(text) : text;
      return validate(value);
    } catch (e) {
      lastErr = e;
      console.warn(`[${role}] attempt ${attempt + 1} failed: ${e.message}`);
    }
  }
  throw lastErr;
}
