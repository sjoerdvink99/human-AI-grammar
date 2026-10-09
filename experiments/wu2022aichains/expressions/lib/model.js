// Single provider boundary: every model step goes through callModel().
// Swap the provider by replacing the body of this function (or by calling setModelProvider()).
import { spawn } from 'node:child_process';

const DEFAULT_TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {object} opts
 * @param {string} opts.system  system prompt for this operation
 * @param {string} opts.prompt  user prompt built from the preceding state
 * @param {object} opts.schema  JSON schema for the structured output
 * @returns {Promise<any>} parsed structured output
 */
async function claudeCliProvider({ system, prompt, schema }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', system,
    '--tools', '',
    '--no-session-persistence',
  ];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, {
      env,
      cwd: process.env.TMPDIR || '/tmp',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, DEFAULT_TIMEOUT_MS);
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
  try {
    envelope = JSON.parse(stdout);
  } catch {
    throw new Error('Could not parse claude CLI output');
  }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  if (envelope.structured_output !== undefined) return envelope.structured_output;
  return extractJson(envelope.result);
}

export function extractJson(text) {
  if (typeof text !== 'string') throw new Error('Model returned no text');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.search(/[[{]/);
  if (start < 0) throw new Error('Model returned no JSON');
  return JSON.parse(candidate.slice(start).trim());
}

let provider = claudeCliProvider;

export function setModelProvider(fn) {
  provider = fn || claudeCliProvider;
}

export function callModel(opts) {
  return provider(opts);
}
