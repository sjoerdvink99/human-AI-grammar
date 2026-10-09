// Single provider boundary for every model step (model_1 and model_2).
// Swap the body of callModel() to use another provider; nothing else changes.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.system  system prompt (defines the model role)
 * @param {string} opts.prompt  user prompt built from the preceding state
 * @param {string} [opts.model] optional model alias
 * @returns {Promise<string>} the model's text output
 */
export async function callModel({ system, prompt, model }) {
  if (process.env.MOCK_MODEL === '1') return mockModel({ system, prompt });
  const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence',
    '--system-prompt', system];
  if (model || process.env.CLAUDE_MODEL) args.push('--model', model || process.env.CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: process.env.TMPDIR || '/tmp', stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result || parsed.subtype}`));
        resolve(String(parsed.result ?? '').trim());
      } catch {
        reject(new Error(`Model call failed (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Parse a JSON object from model text, tolerating code fences. */
export function parseJsonOutput(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < 0) throw new Error('Model did not return JSON');
  return JSON.parse(body.slice(start, end + 1));
}

// Deterministic stand-in used by tests (MOCK_MODEL=1).
function mockModel({ system }) {
  if (system.includes('SVG')) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="#246"/><circle cx="256" cy="256" r="100" fill="#fc6"/></svg>';
  }
  if (system.includes('image prompt')) return 'A calm desk lit by a glowing screen, warm tones.';
  if (system.includes('follow-up')) return 'What made that moment stand out to you?';
  return 'Mock output.';
}
