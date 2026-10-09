// model_1 — the generative language model.
// Every model_1 step in the design goes through callModel(), so the provider can be swapped
// by changing this one function. Default provider: the locally installed Claude Code CLI.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || ''; // empty = CLI default
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * Call the generative model with a prompt and a JSON schema; returns the parsed object.
 * @param {object} opts
 * @param {string} opts.system  system prompt (role of this operation)
 * @param {string} opts.prompt  user prompt built only from the representations in the preceding state
 * @param {object} opts.schema  JSON schema of the expected output
 */
export async function callModel({ system, prompt, schema }) {
  const provider = process.env.MODEL1_PROVIDER || 'claude-cli';
  if (provider === 'claude-cli') return callClaudeCli({ system, prompt, schema });
  throw new Error(`Unknown MODEL1_PROVIDER ${provider}`);
}

function callClaudeCli({ system, prompt, schema }) {
  const args = [
    '-p',
    '--output-format', 'json',
    '--no-session-persistence',
    '--tools', '',
    '--json-schema', JSON.stringify(schema),
  ];
  if (system) args.push('--system-prompt', system);
  if (CLAUDE_MODEL) args.push('--model', CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`Claude CLI returned non-JSON (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error) return reject(new Error(`Claude CLI error: ${parsed.result || parsed.subtype}`));
      if (parsed.structured_output) return resolve(parsed.structured_output);
      try {
        resolve(extractJson(parsed.result));
      } catch (e) {
        reject(new Error(`Could not parse model output: ${String(parsed.result).slice(0, 300)}`));
      }
    });
    // prompt goes via stdin to avoid argv length limits
    child.stdin.end(prompt);
  });
}

export function extractJson(text) {
  const s = String(text).trim();
  try { return JSON.parse(s); } catch { /* fallthrough */ }
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(s.slice(start, end + 1));
  throw new Error('no JSON');
}

/** Call the model, validate with `validate(obj)` (throws on invalid), retry once on failure. */
export async function callModelValidated(opts, validate, retries = 1) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    try {
      const out = await callModel(i === 0 ? opts : { ...opts, prompt: `${opts.prompt}\n\nYour previous answer was invalid: ${lastErr.message}. Follow the schema and constraints exactly.` });
      return validate(out);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}
