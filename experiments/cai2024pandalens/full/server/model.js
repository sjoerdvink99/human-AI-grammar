// The single provider-swappable model function. Every [model_N op] in the design calls callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import path from 'node:path';
import { DATA_DIR } from './state.js';

// Which CLI model each design actor uses (override with env MODEL_FAST / MODEL_SMART).
const FAST = process.env.MODEL_FAST || 'haiku';
const SMART = process.env.MODEL_SMART || 'sonnet';
export const ACTOR_MODELS = {
  model_1: FAST,  // object detection
  model_2: FAST,  // emotion classification
  model_3: FAST,  // audio classification
  model_5: FAST,  // image captioning
  tool_2: FAST,   // image labeling + OCR API stand-in
  model_6: SMART, // language model (moments, blog)
  model_7: SMART, // language model (setup)
};

/**
 * @param {object} o
 * @param {string} o.actor   design actor, e.g. 'model_6'
 * @param {string} o.system  role instructions for this actor/operation
 * @param {string} o.prompt  the user content (built only from the preceding state)
 * @param {object} o.schema  JSON schema of the output
 * @param {string[]} [o.images] absolute paths to images the model must look at
 * @returns {Promise<object>} structured output
 */
export async function callModel({ actor, system, prompt, schema, images = [] }) {
  const model = ACTOR_MODELS[actor] || SMART;
  let fullPrompt = prompt;
  if (images.length) {
    fullPrompt =
      `First use the Read tool to view ${images.length > 1 ? 'these images' : 'this image'}: ` +
      images.map((p) => `"${p}"`).join(', ') + `.\n\n` + prompt;
  }
  const args = [
    '-p', fullPrompt,
    '--output-format', 'json',
    '--model', model,
    '--json-schema', JSON.stringify(schema),
    '--append-system-prompt', system,
    '--tools', images.length ? 'Read' : '',
  ];
  if (images.length) args.push('--allowedTools', 'Read', '--add-dir', path.resolve(DATA_DIR));
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const started = Date.now();
  const out = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: path.resolve(DATA_DIR), stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${actor} timed out`)); }, 180000);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout) return reject(new Error(`claude exited ${code}: ${stderr.slice(0, 500)}`));
      resolve(stdout);
    });
  });
  let parsed;
  try { parsed = JSON.parse(out); } catch { throw new Error(`${actor}: unparseable CLI output`); }
  if (parsed.is_error) throw new Error(`${actor}: ${parsed.result || parsed.subtype}`);
  let result = parsed.structured_output;
  if (!result && typeof parsed.result === 'string') {
    const m = parsed.result.match(/\{[\s\S]*\}/);
    if (m) try { result = JSON.parse(m[0]); } catch { /* fallthrough */ }
  }
  if (!result) throw new Error(`${actor}: no structured output`);
  console.log(`[${actor}/${model}] ${Date.now() - started} ms`);
  return result;
}

/** Call, validate with `validate(result)` (returns error string or null), retry once on failure. */
export async function callModelValidated(opts, validate) {
  let last;
  for (let i = 0; i < 2; i++) {
    const r = await callModel(i ? { ...opts, prompt: opts.prompt + `\n\nYour previous answer was invalid: ${last}. Fix it.` } : opts);
    last = validate ? validate(r) : null;
    if (!last) return r;
  }
  throw new Error(`${opts.actor}: invalid output (${last})`);
}
