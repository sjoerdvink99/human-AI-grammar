// The single entry point for generative/pre-trained language-model calls.
// Swap the provider here (e.g. an HTTP API) without touching callers.
import { spawn } from 'node:child_process';

const TIMEOUT_MS = 180_000;

/**
 * Call a language model with a prompt and get its text reply.
 * Current provider: the locally installed Claude Code CLI in print mode.
 * @param {string} prompt
 * @param {{system?:string}} [opts]
 * @returns {Promise<string>}
 */
export async function callLanguageModel(prompt, opts = {}) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json'];
  if (opts.system) args.push('--append-system-prompt', opts.system);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Language model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(parsed.result || 'model error'));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Call the model and parse the first JSON value in its reply; retries once on invalid output. */
export async function callLanguageModelJSON(prompt, validate, opts = {}) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callLanguageModel(attempt ? `${prompt}\n\nReturn ONLY valid JSON, no prose.` : prompt, opts);
    try {
      const m = text.match(/```(?:json)?\s*([\s\S]*?)```/);
      const raw = m ? m[1] : text.slice(Math.min(...['{', '['].map((c) => (text.indexOf(c) + 1 || Infinity) - 1)));
      const value = JSON.parse(raw);
      return validate ? validate(value) : value;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Model returned invalid JSON: ${lastErr?.message}`);
}
