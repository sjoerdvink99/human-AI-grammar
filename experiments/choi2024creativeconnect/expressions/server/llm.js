// Single provider boundary: every model step in the design goes through callModel().
// Currently backed by the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { DATA_DIR } from './store.js';

const DEFAULT_MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.CLAUDE_TIMEOUT_MS || 300000);

function runClaude(prompt, { images = [], model = DEFAULT_MODEL } = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', prompt, '--output-format', 'json', '--model', model];
    if (images.length) {
      args.push('--allowedTools', 'Read', '--add-dir', path.resolve(DATA_DIR));
    } else {
      args.push('--disallowedTools', 'Bash Edit Write Read WebFetch WebSearch');
    }
    const child = spawn('claude', args, { env, cwd: path.resolve(DATA_DIR), stdio: ['ignore', 'pipe', 'pipe'] });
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
        if (parsed.is_error) return reject(new Error(`claude error: ${parsed.result || parsed.subtype}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
  });
}

export function extractJson(text) {
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fence ? fence[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Call a model and return validated JSON.
 * @param {object} o
 * @param {string} o.role       design actor, e.g. "model_2" (for logging / per-role config)
 * @param {string} o.prompt     full prompt text
 * @param {string[]} [o.images] absolute image paths the model must look at
 * @param {(x:any)=>any} [o.validate] throws on invalid output, returns cleaned value
 */
export async function callModel({ role, prompt, images = [], validate = (x) => x, model }) {
  const roleModel = model || process.env[`CLAUDE_MODEL_${role.toUpperCase()}`] || DEFAULT_MODEL;
  let full = prompt;
  if (images.length) {
    full = `Use the Read tool to view these image files first:\n${images.map((p) => `- ${p}`).join('\n')}\n\n${prompt}`;
  }
  full += '\n\nRespond with ONLY the JSON value, no prose, no markdown fences.';
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const t0 = Date.now();
      const text = await runClaude(full, { images, model: roleModel });
      const value = validate(extractJson(text));
      console.log(`[${role}] ok in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
      return value;
    } catch (e) {
      lastErr = e;
      console.warn(`[${role}] attempt ${attempt + 1} failed: ${e.message}`);
    }
  }
  throw lastErr;
}
