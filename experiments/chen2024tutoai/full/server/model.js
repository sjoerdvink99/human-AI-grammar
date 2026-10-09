// The single model-provider function. Every model step (model_1, model_3) goes
// through callModel(); swap the body to change provider (e.g. Anthropic API).
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.prompt         user prompt
 * @param {string} [opts.system]       appended system prompt
 * @param {object} opts.schema         JSON schema for structured output
 * @param {string[]} [opts.imageDirs]  directories with images the model may Read
 * @returns {Promise<any>} parsed structured output
 */
export async function callModel({ prompt, system, schema, imageDirs = [] }) {
  const args = ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema)];
  if (system) args.push('--append-system-prompt', system);
  if (imageDirs.length) {
    args.push('--add-dir', ...imageDirs, '--allowedTools', 'Read');
  } else {
    args.push('--disallowedTools', 'Bash,Edit,Write,WebFetch,WebSearch,Read,Glob,Grep');
  }
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: imageDirs[0] || process.cwd() });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('model call timed out'));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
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
    throw new Error('could not parse claude CLI output: ' + stdout.slice(0, 300));
  }
  if (envelope.is_error) throw new Error('model error: ' + String(envelope.result).slice(0, 300));
  if (envelope.structured_output) return envelope.structured_output;
  // Fallback: parse JSON from the text result.
  const text = String(envelope.result || '');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('model returned no JSON');
  return JSON.parse(m[0]);
}
