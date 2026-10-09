// The single provider boundary. Every model step (model_1, model_2, model_3) goes through callModel().
// To swap provider (e.g. Anthropic API, OpenAI, a local model), replace the body of callModel only.
import { spawn } from 'node:child_process';
import os from 'node:os';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {object} opts
 * @param {string} opts.system  system prompt for this model role
 * @param {string} opts.prompt  user prompt built only from the representations in the preceding state
 * @param {string} [opts.model] model alias
 * @returns {Promise<string>} the model's text output
 */
export function callModel({ system, prompt, model = 'haiku' }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p',
      '--output-format', 'json',
      '--model', model,
      '--tools', '',
      '--no-session-persistence',
      '--system-prompt', system,
    ];
    // Run in a neutral directory so no project CLAUDE.md leaks into the context.
    const child = spawn(CLAUDE_BIN, args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 400)}`));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`model error: ${String(parsed.result || parsed.subtype || 'unknown').slice(0, 400)}`));
      }
      resolve(parsed.result);
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object/array from model text. */
export function parseJsonLoose(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  if (end <= start) throw new Error('unterminated JSON in model output');
  return JSON.parse(body.slice(start, end + 1));
}

/** Call a model expecting JSON; validate with `validate` (throws on bad output); retry once. */
export async function callModelJson(opts, validate, attempts = 2) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      const text = await callModel(opts);
      return validate(parseJsonLoose(text));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

/** Simple concurrency limiter for model calls. */
export function limiter(max) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= max || !queue.length) return;
    active++;
    const { fn, resolve, reject } = queue.shift();
    fn().then(resolve, reject).finally(() => {
      active--;
      next();
    });
  };
  return (fn) => new Promise((resolve, reject) => {
    queue.push({ fn, resolve, reject });
    next();
  });
}
