// The single swap point for model providers. Every model step (model_1..model_4)
// calls callModel(); replace its body to use a different provider.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.role        model role name, e.g. 'model_1' (for logging)
 * @param {string} opts.system      role-specific system prompt
 * @param {string} opts.prompt      user prompt
 * @param {string[]} [opts.files]   absolute paths of image files the model must look at
 * @param {string} [opts.model]     optional model alias
 * @returns {Promise<string>} the model's text result
 */
export async function callModel({ role, system, prompt, files = [], model }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;

  let fullPrompt = prompt;
  const args = ['-p', '--output-format', 'json', '--append-system-prompt', system];
  if (files.length) {
    const dirs = [...new Set(files.map((f) => f.replace(/\/[^/]+$/, '')))];
    args.push('--allowedTools', 'Read', '--add-dir', ...dirs);
    fullPrompt =
      `First use the Read tool to view these image file(s): ${files.join(', ')}\n\n` + prompt;
  } else {
    args.push('--disallowedTools', 'Bash Edit Write Read Glob Grep WebFetch WebSearch');
  }
  const m = model || process.env.CLAUDE_MODEL;
  if (m) args.push('--model', m);

  const started = Date.now();
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${role}: model call timed out`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${role}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(fullPrompt);
  });
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`${role}: could not parse CLI JSON output`);
  }
  if (parsed.is_error) throw new Error(`${role}: ${parsed.result || 'model error'}`);
  console.log(`[${role}] ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return String(parsed.result ?? '');
}

/** Extract the first JSON value from model text (tolerates code fences / prose). */
export function parseJsonFromText(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = candidate[start];
  const close = open === '{' ? '}' : ']';
  const end = candidate.lastIndexOf(close);
  return JSON.parse(candidate.slice(start, end + 1));
}

/** Call the model, parse JSON, validate; retry once with the validation error. */
export async function callModelJson(opts, validate, retries = 1) {
  let lastErr;
  let prompt = opts.prompt;
  for (let i = 0; i <= retries; i++) {
    try {
      const text = await callModel({ ...opts, prompt });
      return validate(parseJsonFromText(text));
    } catch (e) {
      lastErr = e;
      prompt = `${opts.prompt}\n\nYour previous answer was invalid (${e.message}). Reply with valid JSON only.`;
    }
  }
  throw lastErr;
}
