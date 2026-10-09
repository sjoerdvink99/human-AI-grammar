// The single model-provider function. Swap this implementation to change provider.
// Currently: the locally installed Claude Code CLI in print mode with JSON output.
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * Call the language model with a system prompt and a user prompt.
 * Returns the model's text response.
 * @param {{system: string, prompt: string}} req
 * @returns {Promise<string>}
 */
export function callModel({ system, prompt }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json'];
    if (system) args.push('--system-prompt', system);
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, {
      env,
      cwd: process.env.MODEL_CWD || '/tmp',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Model call timed out'));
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
        return reject(new Error(`Model CLI returned non-JSON (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`Model error: ${String(parsed.result || err).slice(0, 500)}`));
      }
      resolve(parsed.result);
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from model text (tolerates code fences). */
export function parseJsonFromText(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('No JSON object in model output');
  return JSON.parse(body.slice(start, end + 1));
}

/** Call the model expecting JSON; validate with `validate`, retry once on failure. */
export async function callModelJson(req, validate, retries = 1) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const text = await callModel(req);
      const obj = parseJsonFromText(text);
      return validate(obj);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}
