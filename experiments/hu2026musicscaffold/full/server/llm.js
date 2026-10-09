// @ts-check
// The single provider function for every model step (model_1 and model_3).
// Swap the body of callModel to change provider; callers only depend on its signature.
import { spawn } from 'node:child_process';
import os from 'node:os';

const MODEL = process.env.SYSTEMX_MODEL || ''; // e.g. "sonnet"; empty = CLI default
const TIMEOUT_MS = Number(process.env.SYSTEMX_MODEL_TIMEOUT_MS || 240000);

/**
 * Call the language model with a system prompt, a user prompt, and a JSON schema for the output.
 * Returns the parsed structured output.
 * @param {{ system: string, prompt: string, schema: object, label?: string }} req
 * @returns {Promise<any>}
 */
export async function callModel({ system, prompt, schema, label = 'model' }) {
  if (process.env.SYSTEMX_FAKE_MODEL) {
    const { fakeModel } = await import('./fake-model.js');
    return fakeModel(label, prompt);
  }
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--system-prompt', system,
    '--json-schema', JSON.stringify(schema),
    '--tools', '',
  ];
  if (MODEL) args.push('--model', MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${label}: model timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${label}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope;
  try { envelope = JSON.parse(String(stdout)); } catch { throw new Error(`${label}: unreadable CLI output`); }
  if (envelope.is_error) throw new Error(`${label}: ${envelope.result || envelope.subtype}`);
  let data = envelope.structured_output;
  if (data == null && typeof envelope.result === 'string') {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) data = JSON.parse(m[0]);
  }
  if (data == null) throw new Error(`${label}: no structured output`);
  console.log(`[llm] ${label} ok in ${Date.now() - started} ms`);
  return data;
}
