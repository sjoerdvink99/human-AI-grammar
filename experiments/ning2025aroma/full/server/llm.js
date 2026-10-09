// Single provider boundary for every model step (model_1 … model_4).
// Swap the body of callModel() to use another provider; everything else
// in the app only depends on its signature.
//
// Current provider: the locally installed Claude Code CLI
//   claude -p --output-format json [--json-schema …] [--tools Read]
// started with the CLAUDECODE environment variable removed.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { DATA_DIR } from './store.js';

/** Model per actor role in the design. Override with env vars. */
export const MODEL_FOR_ROLE = {
  model_1: process.env.MODEL_1 || 'sonnet', // vision-language model (offline)
  model_2: process.env.MODEL_2 || 'sonnet', // audio-language model substitute (offline)
  model_3: process.env.MODEL_3 || 'haiku',  // multimodal model (live monitoring)
  model_4: process.env.MODEL_4 || 'haiku',  // language model (interactive)
};

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = {
  model_1: 180000, model_2: 180000,           // offline batches
  model_3: 60000, model_4: 60000,             // live interaction
};
const timeoutFor = (role) => Number(process.env.MODEL_TIMEOUT_MS) || TIMEOUT_MS[role] || 120000;

// Concurrent `claude -p` processes were observed to block each other, so calls
// are queued (MODEL_CONCURRENCY, default 1). Interactive roles (model_4, then
// model_3 monitoring) are served before offline preprocessing.
const CONCURRENCY = Math.max(1, Number(process.env.MODEL_CONCURRENCY || 1));
const PRIORITY = { model_4: 0, model_3: 1, model_1: 2, model_2: 2 };
const waiting = [];
let active = 0;
function acquire(role) {
  return new Promise((resolve) => {
    waiting.push({ p: PRIORITY[role] ?? 3, seq: waiting.length ? waiting[waiting.length - 1].seq + 1 : 0, resolve });
    waiting.sort((a, b) => a.p - b.p || a.seq - b.seq);
    pumpQueue();
  });
}
function pumpQueue() {
  while (active < CONCURRENCY && waiting.length) { active++; waiting.shift().resolve(); }
}
function release() { active--; pumpQueue(); }

/**
 * Call a model.
 * @param {object} opts
 * @param {'model_1'|'model_2'|'model_3'|'model_4'} opts.role  actor in the design
 * @param {string} opts.system   system prompt (one per operation)
 * @param {string} opts.prompt   user prompt
 * @param {string[]} [opts.images] absolute paths of image files to show the model
 * @param {object} [opts.schema]  JSON schema; when given, returns a validated object
 * @returns {Promise<string|object>}
 */
export async function callModel(opts) {
  await acquire(opts.role);
  try { return await callModelNow(opts); } finally { release(); }
}

async function callModelNow({ role, system, prompt, images = [], schema }) {
  const model = MODEL_FOR_ROLE[role] || 'haiku';
  const args = ['-p', '--output-format', 'json', '--model', model,
    '--system-prompt', system, '--setting-sources', '', '--strict-mcp-config'];
  let fullPrompt = prompt;
  if (images.length) {
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', DATA_DIR);
    fullPrompt = `${prompt}\n\nImages (open each one with the Read tool before answering, in this order):\n` +
      images.map((p, i) => `[image ${i + 1}] ${path.resolve(p)}`).join('\n');
  } else {
    args.push('--tools', '');
  }
  if (schema) args.push('--json-schema', JSON.stringify(schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const run = () => new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: DATA_DIR, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(Object.assign(new Error(`${role} timed out`), { timeout: true })); }, timeoutFor(role));
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(fullPrompt);
  });
  // One retry when the CLI hangs (observed intermittently).
  const stdout = await run().catch((e) => (e.timeout ? run() : Promise.reject(e)));

  let parsed;
  try { parsed = JSON.parse(stdout); } catch { throw new Error(`Unparseable CLI output: ${stdout.slice(0, 300)}`); }
  if (parsed.is_error) throw new Error(`Model error: ${parsed.result || parsed.subtype}`);
  if (!schema) return String(parsed.result ?? '').trim();

  let obj = parsed.structured_output;
  if (obj == null) {
    const m = String(parsed.result || '').match(/\{[\s\S]*\}/);
    if (m) { try { obj = JSON.parse(m[0]); } catch { /* fallthrough */ } }
  }
  if (obj == null || typeof obj !== 'object') throw new Error(`${role} returned no structured output`);
  return obj;
}
