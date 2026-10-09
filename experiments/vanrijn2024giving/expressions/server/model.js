// The single model-provider boundary. Every `[model …]` step in the design goes through callModel().
// To swap provider (e.g. an HTTP API), replace the body of callModel and keep its contract:
//   callModel({ system, prompt }) -> Promise<string>  (the model's text reply)
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || ''; // empty = CLI default
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

export async function callModel({ system, prompt }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', ''];
  if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL);
  if (system) args.push('--system-prompt', system);
  const out = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`claude exited ${code}: ${stderr || stdout}`.slice(0, 800)));
      else resolve(stdout);
    });
    child.stdin.end(prompt);
  });
  let parsed;
  try { parsed = JSON.parse(out); } catch { throw new Error('could not parse CLI JSON envelope'); }
  if (parsed.is_error) throw new Error(`model error: ${parsed.result || parsed.subtype}`);
  return String(parsed.result ?? '');
}

/** Extract the first JSON value from a model reply (tolerates ```json fences and prose). */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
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
