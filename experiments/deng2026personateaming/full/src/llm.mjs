// The single model-provider boundary. Every model step in the design goes through callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// Set MODEL_PROVIDER=mock for an offline deterministic provider (used by tests).
import { spawn } from 'node:child_process';
import os from 'node:os';

const ROLE_MODELS = {
  model_1: process.env.MODEL_1 || 'sonnet', // attacker: persona generation + prompt mutation
  model_2: process.env.MODEL_2 || 'sonnet', // judge: persona scoring + attack success
  model_3: process.env.MODEL_3 || 'haiku',  // target language model under test
  model_4: process.env.MODEL_4 || 'sonnet', // suggestion generator (Playground)
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {{role: 'model_1'|'model_2'|'model_3'|'model_4', system: string, prompt: string}} args
 * @returns {Promise<string>} the model's text output
 */
export async function callModel({ role, system, prompt }) {
  const provider = process.env.MODEL_PROVIDER || 'claude-cli';
  if (provider === 'mock') return (await import('./mock.mjs')).mockModel({ role, system, prompt });
  return claudeCli({ model: ROLE_MODELS[role] || 'sonnet', system, prompt });
}

function claudeCli({ model, system, prompt }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--model', model, '--system-prompt', system, '--tools', ''];
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch {
        return reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error) return reject(new Error(`claude CLI error: ${parsed.result || parsed.subtype}`));
      resolve(String(parsed.result ?? ''));
    });
    child.stdin.end(prompt); // prompt via stdin avoids argv length limits
  });
}

/** Extract the first JSON object/array from model text (tolerates code fences and prose). */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('model output contained no JSON');
  const open = body[start], close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(body.slice(start, i + 1));
  }
  throw new Error('model output contained unterminated JSON');
}

/** Call a model expecting JSON; validate with `check`, retry once with the validation error. */
export async function callModelJson({ role, system, prompt, check }) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid (${lastErr.message}). Reply with valid JSON only.`;
    const text = await callModel({ role, system, prompt: p });
    try { return check(extractJson(text)); } catch (e) { lastErr = e; }
  }
  throw new Error(`${role} returned invalid output: ${lastErr.message}`);
}
