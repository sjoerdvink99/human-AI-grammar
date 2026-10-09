// The single model-provider function. Every [model …] step in the design goes through callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`), started
// with CLAUDECODE removed from the environment. To swap providers, reimplement this function only.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { DATA_DIR } from './store.js';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.system   role/configuration of this model operation
 * @param {string} opts.prompt   task prompt built only from the preceding state
 * @param {string[]} [opts.images] absolute paths of images the model must look at
 * @returns {Promise<any>} parsed JSON object returned by the model
 */
export async function callModel({ system, prompt, images = [] }) {
  const imageBlock = images.length
    ? `\n\nFirst use the Read tool to view these image files (absolute paths), in this order:\n${images.map((p, i) => `${i + 1}. ${path.resolve(p)}`).join('\n')}\n`
    : '';
  const fullPrompt = `${system}\n${imageBlock}\n${prompt}\n\nRespond with ONLY one JSON object, no prose, no markdown fences.`;

  const args = ['-p', fullPrompt, '--output-format', 'json'];
  if (images.length) args.push('--allowedTools', 'Read', '--add-dir', DATA_DIR);
  if (process.env.MODEL_NAME) args.push('--model', process.env.MODEL_NAME);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: DATA_DIR, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('Could not parse CLI output: ' + stdout.slice(0, 300)); }
  if (envelope.is_error) throw new Error('Model error: ' + String(envelope.result).slice(0, 300));
  return extractJson(String(envelope.result ?? ''));
}

export function extractJson(text) {
  const t = text.replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(t); } catch { /* fall through */ }
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(t.slice(start, end + 1)); } catch { /* fall through */ }
  }
  throw new Error('Model did not return valid JSON: ' + t.slice(0, 200));
}
