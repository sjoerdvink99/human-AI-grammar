// The single provider boundary. Every [model_N op] in the design goes through callModel().
// Swap this file to use another provider (e.g. the Anthropic API) without touching the pipeline.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 120000);

function runClaude({ system, prompt, model }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence'];
    if (model) args.push('--model', model);
    if (system) args.push('--system-prompt', system);
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch { return reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 400)}`)); }
      if (parsed.is_error || parsed.subtype?.startsWith?.('error')) return reject(new Error(`model error: ${String(parsed.result || parsed.subtype).slice(0, 400)}`));
      resolve(String(parsed.result ?? ''));
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from model text (tolerates code fences and prose). */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const src = fenced ? fenced[1] : text;
  const start = src.indexOf('{');
  if (start < 0) throw new Error('no JSON object in model output');
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(src.slice(start, i + 1));
  }
  throw new Error('unterminated JSON object in model output');
}

/**
 * Call a model role and return validated JSON.
 * @param {{system:string, model?:string}} role  role configuration (one per model_N)
 * @param {string} prompt  user prompt built only from the representations of the preceding state
 * @param {(json:any)=>any} validate  throws on invalid output; its return value is the result
 */
export async function callModel(role, prompt, validate, { retries = 1 } = {}) {
  let lastErr;
  let p = prompt;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let text;
    try {
      text = await runClaude({ system: role.system, prompt: p, model: role.model });
    } catch (e) {
      lastErr = e; // timeout or CLI failure: retry once with the same prompt
      continue;
    }
    try {
      return validate(extractJson(text));
    } catch (e) {
      lastErr = e;
      p = `${prompt}\n\nYour previous answer was invalid (${e.message}). Reply again with ONLY the JSON object.`;
    }
  }
  throw lastErr;
}
