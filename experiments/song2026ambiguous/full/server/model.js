// The single model entry point. Swap the provider here.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 300_000);

/**
 * Call the model.
 * @param {object} opts
 * @param {string} opts.prompt      full prompt text
 * @param {string} [opts.cwd]       working directory (image files referenced by relative path live here)
 * @param {boolean} [opts.readFiles] allow the model to read files in cwd (needed to look at images)
 * @returns {Promise<string>} the model's final text answer
 */
export async function callModel({ prompt, cwd = process.cwd(), readFiles = false }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', prompt, '--output-format', 'json'];
  if (readFiles) args.push('--allowedTools', 'Read');

  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model timed out after ${TIMEOUT_MS / 1000}s`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch {
        return reject(new Error(`model CLI returned non-JSON (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
      if (parsed.is_error || parsed.subtype?.startsWith('error')) {
        return reject(new Error(`model error: ${parsed.result || parsed.subtype}`));
      }
      resolve(String(parsed.result ?? ''));
    });
  });
}

/** Pull the first JSON object out of a model answer (tolerates ```json fences and prose). */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in model output');
  return JSON.parse(candidate.slice(start, end + 1));
}
