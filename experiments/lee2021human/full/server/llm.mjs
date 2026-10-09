// The single model-provider function. Every `model` step in the design goes through callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap providers by replacing callModel
// or by setting MODEL_PROVIDER=mock (deterministic, for tests and offline demos).

import { spawn } from 'node:child_process';
import os from 'node:os';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/** Extract the first JSON object from model text (tolerates ```json fences and surrounding prose). */
export function extractJson(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('model output contained no JSON object');
  return JSON.parse(candidate.slice(start, end + 1));
}

function runClaude(prompt) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json'];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`could not start claude CLI: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let envelope;
      try { envelope = JSON.parse(out); } catch { return reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 400)}`)); }
      if (envelope.is_error) return reject(new Error(`claude CLI error: ${String(envelope.result).slice(0, 400)}`));
      resolve(String(envelope.result ?? ''));
    });
    child.stdin.end(prompt);
  });
}

let mockHandler = null;
/** Install a deterministic handler used when MODEL_PROVIDER=mock: (task, prompt) => object. */
export function setMockHandler(fn) { mockHandler = fn; }

/**
 * Call the model for one design operation and return validated JSON.
 * @param {string} task      operation name (for logging / mock routing), e.g. 'model train'
 * @param {string} prompt    full prompt, built only from the representations in the preceding state
 * @param {(obj:any)=>any} validate  throws on invalid output, returns the cleaned value
 */
export async function callModel(task, prompt, validate = (x) => x, { retries = 1 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const p = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid (${lastErr.message}). Return ONLY the corrected JSON object.`;
      const raw = process.env.MODEL_PROVIDER === 'mock'
        ? JSON.stringify(await mockHandler(task, p))
        : await runClaude(p);
      return validate(extractJson(raw));
    } catch (e) {
      lastErr = e;
      console.warn(`[model] ${task} attempt ${attempt + 1} failed: ${e.message}`);
    }
  }
  throw new Error(`${task} failed: ${lastErr.message}`);
}
