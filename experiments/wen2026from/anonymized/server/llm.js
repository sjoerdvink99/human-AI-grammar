// The single model-provider boundary. Every [model_N op] step goes through callModel().
// Swap this file to change provider (e.g. the Anthropic API) without touching the steps.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.role     model role, e.g. "model_1" (logged; each role has its own system prompt)
 * @param {string} opts.system   system prompt for this role
 * @param {string} opts.prompt   user prompt, built only from the representations in the preceding state
 * @param {string} [opts.imageDir] directory containing images the model may look at (enables the Read tool there)
 * @returns {Promise<string>} the model's text result
 */
export async function callModel({ role, system, prompt, imageDir }) {
  if (process.env.MOCK_MODEL) {
    const mock = await import('./mockModel.js');
    return mock.mockModel({ role, system, prompt });
  }
  const args = ['-p', '--output-format', 'json', '--system-prompt', system];
  if (imageDir) args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', imageDir);
  else args.push('--tools', '');
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const out = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: imageDir || process.cwd(), stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${role}: model call timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', d => (stdout += d));
    child.stderr.on('data', d => (stderr += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0 && !stdout) return reject(new Error(`${role}: claude exited ${code}: ${stderr.slice(0, 500)}`));
      resolve(stdout);
    });
    child.stdin.end(prompt);
  });
  let parsed;
  try { parsed = JSON.parse(out); } catch { throw new Error(`${role}: could not parse CLI output`); }
  if (parsed.is_error) throw new Error(`${role}: ${parsed.result || 'model error'}`);
  console.log(`[${role}] ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return String(parsed.result ?? '');
}

/** Extract the first JSON object from model text (tolerates code fences and prose around it). */
export function extractJson(text) {
  const t = text.replace(/```(?:json)?/gi, '');
  const s = t.indexOf('{'), e = t.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('no JSON object in model output');
  return JSON.parse(t.slice(s, e + 1));
}

/** Call a model, parse + validate its output, retry once with the validation error appended. */
export async function callValidated(opts, parse, attempts = 2) {
  let lastErr;
  let prompt = opts.prompt;
  for (let i = 0; i < attempts; i++) {
    const text = await callModel({ ...opts, prompt });
    try { return parse(text); } catch (e) {
      lastErr = e;
      prompt = `${opts.prompt}\n\nYour previous answer was rejected: ${e.message}. Follow the output format exactly.`;
    }
  }
  throw new Error(`${opts.role}: invalid output after ${attempts} attempts (${lastErr.message})`);
}
