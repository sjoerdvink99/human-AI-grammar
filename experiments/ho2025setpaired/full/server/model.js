// The single entry point for every model step. Swap the provider here.
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const SYSTEM = 'You are a careful backend service for a children\'s educational reading app. ' +
  'You always answer with one JSON object only: no prose, no markdown fences.';

/** Run the Claude Code CLI once and return the text of its result. */
function runClaudeCli(prompt, { timeoutMs = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE; // allow running from inside a Claude Code session
    const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', SYSTEM];
    if (process.env.SYSTEMX_MODEL) args.push('--model', process.env.SYSTEMX_MODEL);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('model call timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited with ${code}: ${(err || out).slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`claude error: ${envelope.result}`));
        resolve(String(envelope.result ?? ''));
      } catch (e) {
        reject(new Error(`could not parse CLI output: ${out.slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from a model reply (tolerates code fences or stray prose). */
export function parseJsonReply(text) {
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(cleaned); } catch { /* fall through */ }
  const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
  throw new Error('model reply contained no JSON object');
}

let provider = runClaudeCli;
/** For tests: replace the provider with a function (prompt) => Promise<string>. */
export function setProvider(fn) { provider = fn; }

/**
 * Call the model with a prompt and validate the JSON reply.
 * `validate(obj)` returns the cleaned value or throws; on failure the call is retried
 * with the validation error appended, up to `retries` times.
 */
export async function callModel(prompt, validate = (x) => x, { retries = 1, label = 'model' } = {}) {
  let lastError;
  let p = prompt;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const t0 = Date.now();
    try {
      const text = await provider(p);
      const value = validate(parseJsonReply(text));
      console.log(`[${label}] ok in ${Date.now() - t0} ms (attempt ${attempt + 1})`);
      return value;
    } catch (e) {
      lastError = e;
      console.warn(`[${label}] attempt ${attempt + 1} failed: ${e.message}`);
      p = `${prompt}\n\nYour previous answer was rejected: ${e.message}\nReturn corrected JSON only.`;
    }
  }
  throw lastError;
}
