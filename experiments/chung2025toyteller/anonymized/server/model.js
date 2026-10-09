// The single provider boundary for every [model ...] step in the design.
// Swap the provider by replacing `runProvider`; nothing else calls the CLI.
import { spawn } from 'node:child_process';

// Distinct model roles from the design (model_1 … model_7), each with its own configuration.
export const MODEL_ROLES = {
  model_1: { name: 'feature extractor', model: 'haiku' },
  model_2: { name: 'typology classifier', model: 'haiku' },
  model_3: { name: 'room zoner', model: 'sonnet', effort: 'low' },
  model_4: { name: 'furnisher', model: 'sonnet', effort: 'low' },
  model_5: { name: 'text-to-feature encoder', model: 'haiku' },
  model_6: { name: 'general language model', model: 'sonnet', effort: 'low' },
  model_7: { name: 'mood image generator', model: 'sonnet', effort: 'low' },
};

function modelFor(role) {
  const envKey = `MODEL_${role.toUpperCase()}`;
  return process.env[envKey] || MODEL_ROLES[role]?.model;
}

function runProvider({ prompt, system, model, effort, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--tools', '', '--strict-mcp-config', '--no-session-persistence'];
    if (model) args.push('--model', model);
    if (effort) args.push('--effort', effort);
    if (system) args.push('--system-prompt', system);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); const e = new Error(`model timed out after ${timeoutMs} ms`); e.timeout = true; reject(e); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch {
        return reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error) return reject(new Error(`model error: ${String(parsed.result).slice(0, 500)}`));
      resolve(String(parsed.result ?? ''));
    });
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON value out of a model's text reply (tolerates code fences and prose). */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON found in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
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
 * callModel(role, prompt, opts) — the one function every model step goes through.
 *  - opts.json: parse the reply as JSON and run opts.validate on it; retry once with the error fed back.
 *  - returns plain text when opts.json is false.
 */
export async function callModel(role, prompt, { json = false, validate = (x) => x, system, timeoutMs = 120000, retries = 1 } = {}) {
  if (!MODEL_ROLES[role]) throw new Error(`unknown model role ${role}`);
  const effort = process.env[`EFFORT_${role.toUpperCase()}`] || MODEL_ROLES[role].effort;
  let lastErr;
  let p = prompt;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let text;
    try {
      text = await runProvider({ prompt: p, system, model: modelFor(role), effort, timeoutMs });
    } catch (e) {
      lastErr = e;
      if (e.timeout && attempt < retries) continue; // a stalled CLI call: try once more
      throw e;
    }
    if (!json) return text.trim();
    try {
      return validate(extractJson(text));
    } catch (e) {
      lastErr = e;
      p = `${prompt}\n\nYour previous reply was invalid (${e.message}). Reply again with ONLY the JSON object, no prose.`;
    }
  }
  throw lastErr;
}
