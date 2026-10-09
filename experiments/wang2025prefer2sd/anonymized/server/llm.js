// The single swap point for every model step (model_1 … model_5).
// Calls the locally installed Claude Code CLI: `claude -p --output-format json`,
// with CLAUDECODE removed from the environment. Responses are cached on disk by prompt hash.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = path.join(ROOT, 'data', 'cache');
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 300000);

/** Extract the first JSON object/array from a model's text answer. */
export function extractJson(text) {
  if (typeof text !== 'string') throw new Error('model returned no text');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output: ' + text.slice(0, 200));
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i];
    if (inStr) {
      if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(body.slice(start, i + 1));
  }
  throw new Error('unterminated JSON in model output');
}

function runClaude(prompt, { cwd, allowFileRead }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json'];
    if (allowFileRead) args.push('--tools', 'Read', '--allowedTools', 'Read');
    else args.push('--tools', '');
    if (process.env.MODEL_NAME) args.push('--model', process.env.MODEL_NAME);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error('model error: ' + String(parsed.result).slice(0, 300)));
        resolve(parsed.result);
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/**
 * callModel — the provider-neutral model interface.
 * @param {object} o
 * @param {string} o.role       which design actor this is (model_1 … model_5); used for logs and cache keys
 * @param {string} o.system     role instructions
 * @param {string} o.prompt     task input, built only from the representations in the preceding state
 * @param {string[]} [o.files]  absolute paths of image files the model must look at
 * @param {(x:any)=>any} [o.validate] throws on invalid output; returns the cleaned value
 * @param {boolean} [o.noCache]
 * @returns {Promise<any>} parsed + validated JSON
 */
export async function callModel({ role, system, prompt, files = [], validate = (x) => x, noCache = false }) {
  const fileList = files.length
    ? '\n\nUse the Read tool to view each of these image files before answering:\n' + files.map((f) => '- ' + f).join('\n')
    : '';
  const full = `${system}\n\n${prompt}${fileList}\n\nAnswer with a single JSON value only, no prose.`;
  const key = createHash('sha256').update(role + '\n' + full).digest('hex').slice(0, 24);
  const cacheFile = path.join(CACHE_DIR, `${role}-${key}.json`);
  if (!noCache && fs.existsSync(cacheFile)) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));

  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const t0 = Date.now();
      const text = await runClaude(
        attempt === 0 ? full : full + '\n\nYour previous answer was invalid (' + lastErr.message + '). Return valid JSON exactly as specified.',
        { cwd: files.length ? path.dirname(files[0]) : ROOT, allowFileRead: files.length > 0 },
      );
      const value = validate(extractJson(text));
      console.log(`[${role}] ok in ${Date.now() - t0} ms`);
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(cacheFile, JSON.stringify(value));
      return value;
    } catch (e) {
      lastErr = e;
      console.warn(`[${role}] attempt ${attempt + 1} failed: ${e.message}`);
    }
  }
  throw lastErr;
}
