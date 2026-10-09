// The single model-provider function. Every model step in the design goes through callModel().
// Swap the body to use another provider (e.g. the Anthropic API) without touching callers.
import { spawn } from 'node:child_process';
import os from 'node:os';

const MODEL = process.env.CLAUDE_MODEL || 'haiku';
const TIMEOUT_MS = Number(process.env.CLAUDE_TIMEOUT_MS || 180000);

function runClaude(prompt, { model = MODEL } = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json'];
    if (model) args.push('--model', model);
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(String(env.result).slice(0, 500)));
        resolve(String(env.result ?? ''));
      } catch (e) { reject(new Error('could not parse claude output: ' + out.slice(0, 300))); }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON value from model text (tolerates ```json fences). */
export function extractJSON(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start], close = open === '[' ? ']' : '}';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(body.slice(start, i + 1));
  }
  throw new Error('unterminated JSON in model output');
}

/**
 * callModel(prompt, validate) → validated JSON value.
 * `validate(value)` must return the cleaned value or throw; one retry on failure.
 */
export async function callModel(prompt, validate = v => v, { retries = 1 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const text = await runClaude(attempt ? prompt + '\n\nYour previous answer was invalid (' + lastErr.message + '). Return ONLY valid JSON in the requested shape.' : prompt);
      return validate(extractJSON(text));
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}
