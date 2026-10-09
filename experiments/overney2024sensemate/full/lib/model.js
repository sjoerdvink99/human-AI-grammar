// Single provider boundary for every model step.
// Replace callModel to swap the provider (e.g. an HTTP API).
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || ''; // empty = CLI default
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * Call a model with a prompt and a JSON schema for its structured output.
 * @param {{role: string, system: string, prompt: string, schema: object}} req
 *   role: which model role in the design (model_1 / model_2), used for logging/config.
 * @returns {Promise<object>} the structured output (validated by the caller)
 */
export async function callModel({ role, system, prompt, schema }) {
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', system,
    '--tools', '',
  ];
  if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const started = Date.now();
  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${role}: model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`${role}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`${role}: could not parse CLI output`);
  }
  if (envelope.is_error) throw new Error(`${role}: ${envelope.result || 'model error'}`);
  let out = envelope.structured_output;
  if (out == null && typeof envelope.result === 'string') {
    const m = envelope.result.match(/\{[\s\S]*\}/);
    if (m) out = JSON.parse(m[0]);
  }
  if (out == null) throw new Error(`${role}: no structured output`);
  console.log(`[model] ${role} ok in ${Date.now() - started} ms`);
  return out;
}
