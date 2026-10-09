// The single provider boundary. Every model step in the design goes through callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap the body of this function
// to use another provider; callers only depend on {system, prompt, schema, model} -> object.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.system   system prompt (one per operation)
 * @param {string} opts.prompt   user prompt built only from the preceding state
 * @param {object} opts.schema   JSON schema for the structured output
 * @param {string} [opts.model]  model alias for this role (model_1 / model_2)
 * @returns {Promise<any>} parsed structured output
 */
export async function callModel({ system, prompt, schema, model }) {
  const args = [
    '-p',
    '--output-format', 'json',
    '--tools', '',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', system,
  ];
  if (model) args.push('--model', model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });

  let envelope;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error(`Could not parse CLI output: ${stdout.slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  if (envelope.structured_output !== undefined && envelope.structured_output !== null) {
    return envelope.structured_output;
  }
  // Fallback: parse JSON from the text result.
  const text = String(envelope.result || '');
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('Model returned no JSON');
  return JSON.parse(match[0]);
}
