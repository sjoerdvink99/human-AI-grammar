// The single model-provider function. Every model step in the design goes through callModel().
// Provider: locally installed Claude Code CLI (`claude -p --output-format json`), started with
// CLAUDECODE removed from the environment. Swap this function to change provider.
import { spawn } from 'node:child_process';
import os from 'node:os';

const MODEL = process.env.MODEL_NAME || ''; // optional, e.g. "sonnet"
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {object} p
 * @param {string} p.system  system prompt for this operation
 * @param {string} p.prompt  user prompt built from the representations in the preceding state
 * @param {object} p.schema  JSON schema of the expected output
 * @returns {Promise<object>} parsed structured output
 */
export async function callModel({ system, prompt, schema }) {
  const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', system, '--json-schema', JSON.stringify(schema)];
  if (MODEL) args.push('--model', MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const raw = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });
  let envelope;
  try { envelope = JSON.parse(raw); } catch { throw new Error(`Unparseable CLI output: ${raw.slice(0, 300)}`); }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  if (envelope.structured_output) return envelope.structured_output;
  // Fallback: parse JSON from the text result.
  const text = String(envelope.result || '');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Model returned no JSON');
  return JSON.parse(m[0]);
}
