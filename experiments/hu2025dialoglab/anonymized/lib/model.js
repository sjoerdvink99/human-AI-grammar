// The single model entry point. Every [model generate]~ step goes through callModel().
// Provider: locally installed Claude Code CLI (`claude -p --output-format json`).
// Swap the provider by replacing `runProvider`.
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 120000);

function runProvider(prompt, { system } = {}) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--tools', ''];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    if (system) args.push('--system-prompt', system);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(parsed.result || 'model error'));
        resolve(String(parsed.result ?? '').trim());
      } catch {
        reject(new Error(`model CLI failed (code ${code}): ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/**
 * callModel(prompt, { system, json, validate })
 *  - returns plain text, or a parsed + validated object when `json` is true.
 *  - JSON outputs are retried once when they fail validation.
 */
export async function callModel(prompt, opts = {}) {
  if (!opts.json) return runProvider(prompt, opts);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await runProvider(
      attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was not valid. Return ONLY the JSON object.`,
      opts,
    );
    try {
      const obj = extractJson(text);
      return opts.validate ? opts.validate(obj) : obj;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`model returned invalid JSON: ${lastErr?.message}`);
}

export function extractJson(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object found');
  return JSON.parse(text.slice(start, end + 1));
}
