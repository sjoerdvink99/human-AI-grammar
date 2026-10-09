// Single model-provider boundary. Every model step goes through callModel().
// To swap provider (e.g. Anthropic API, local model), reimplement this one function.
import { spawn } from 'node:child_process';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

const TMP_DIR = path.resolve('.tmp');
const DEFAULT_MODEL = process.env.MODEL || 'haiku';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 120000);

/**
 * @param {object} opts
 * @param {string} opts.system   role/system prompt for this model instance
 * @param {string} opts.prompt   user prompt built from the preceding state only
 * @param {object} opts.schema   JSON Schema for the structured output
 * @param {string[]} [opts.images] base64 JPEG data (no data: prefix) or data URLs
 * @param {string} [opts.model]
 * @returns {Promise<{output: any, meta: {duration_ms:number, cost_usd?:number, model:string}}>}
 */
export async function callModel({ system, prompt, schema, images = [], model = DEFAULT_MODEL }) {
  await mkdir(TMP_DIR, { recursive: true });
  const files = [];
  for (const img of images) {
    const b64 = img.replace(/^data:image\/\w+;base64,/, '');
    const file = path.join(TMP_DIR, `${randomUUID()}.jpg`);
    await writeFile(file, Buffer.from(b64, 'base64'));
    files.push(file);
  }
  let fullPrompt = prompt;
  if (files.length) {
    fullPrompt =
      `First use the Read tool to view these image file(s), in order:\n${files.map((f, i) => `  image ${i + 1}: ${f}`).join('\n')}\n\n` +
      prompt;
  }
  const args = [
    '-p', fullPrompt,
    '--output-format', 'json',
    '--model', model,
    '--json-schema', JSON.stringify(schema),
    '--append-system-prompt', system,
    '--tools', files.length ? 'Read' : '',
    ...(files.length ? ['--allowedTools', 'Read', '--add-dir', TMP_DIR] : []),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const started = Date.now();
  try {
    const stdout = await run('claude', args, env, TMP_DIR);
    const parsed = JSON.parse(stdout);
    if (parsed.is_error) throw new Error(`model error: ${parsed.result || parsed.subtype}`);
    let output = parsed.structured_output;
    if (output === undefined) output = extractJson(parsed.result);
    return { output, meta: { duration_ms: Date.now() - started, cost_usd: parsed.total_cost_usd, model } };
  } finally {
    await Promise.all(files.map((f) => rm(f, { force: true })));
  }
}

function run(cmd, args, env, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { env, cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
}

function extractJson(text) {
  if (typeof text !== 'string') throw new Error('no model output');
  const m = text.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  if (!m) throw new Error('model output was not JSON');
  return JSON.parse(m[0]);
}
