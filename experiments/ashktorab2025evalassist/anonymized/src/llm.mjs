// Single provider boundary. Every model step in the app goes through callModel().
// Swap the provider by replacing `provider` (e.g. with an Anthropic SDK call) or via setProvider().
import { spawn } from 'node:child_process';
import os from 'node:os';

export const MODELS = ['haiku', 'sonnet', 'opus'];

function claudeCli({ system, prompt, model }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--model', model, '--tools', '', '--system-prompt', system];
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, 180000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error('model error: ' + parsed.result));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(prompt);
  });
}

let provider = claudeCli;
export function setProvider(fn) { provider = fn; }

/** Extract the first JSON value from model text. */
export function parseJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start], close = open === '[' ? ']' : '}';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * callModel — one model call returning validated JSON.
 * @param {{system:string, prompt:string, model?:string, validate?:(v:any)=>any}} req
 * validate should return the cleaned value or throw; one retry is made on failure.
 */
export async function callModel({ system, prompt, model = 'haiku', validate = (v) => v }) {
  if (!MODELS.includes(model)) model = 'haiku';
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid (${lastErr.message}). Reply with valid JSON only.`;
    try {
      const text = await provider({ system, prompt: p, model });
      return validate(parseJson(text));
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

/** Run async fn over chunks with limited concurrency, preserving order. */
export async function mapChunks(items, size, concurrency, fn) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  const results = new Array(chunks.length);
  let next = 0;
  async function worker() { while (next < chunks.length) { const i = next++; results[i] = await fn(chunks[i]); } }
  await Promise.all(Array.from({ length: Math.min(concurrency, chunks.length) }, worker));
  return results.flat();
}
