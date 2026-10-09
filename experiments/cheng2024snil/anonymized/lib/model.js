// The single model-provider seam. Every [model_n op] in the design goes through callModel().
// Default provider: the locally installed Claude Code CLI in print mode with structured output.
// To swap providers, replace `providers.claudeCli` or set MODEL_PROVIDER to another key.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

const providers = {
  async claudeCli({ system, prompt, schema, model }) {
    const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence'];
    if (system) args.push('--system-prompt', system);
    if (schema) args.push('--json-schema', JSON.stringify(schema));
    if (model) args.push('--model', model);
    const env = { ...process.env };
    delete env.CLAUDECODE; // the CLI refuses/behaves differently when nested inside Claude Code
    const stdout = await new Promise((resolve, reject) => {
      const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
      child.stdin.end(prompt); // prompt via stdin: no argv length limits, no leading '-' parsed as a flag
      let out = '';
      let err = '';
      const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`)); }, TIMEOUT_MS);
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { err += d; });
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
        else resolve(out);
      });
    });
    let envelope;
    try { envelope = JSON.parse(stdout); } catch { throw new Error(`unparseable CLI output: ${stdout.slice(0, 300)}`); }
    if (envelope.is_error) throw new Error(`model error: ${envelope.result || envelope.subtype}`);
    if (envelope.structured_output !== undefined && envelope.structured_output !== null) return envelope.structured_output;
    return parseJsonLoose(envelope.result);
  },
};

export function parseJsonLoose(text) {
  if (typeof text !== 'string') return text;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('model returned no JSON');
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf('}'), body.lastIndexOf(']')) + 1));
}

/**
 * Call a model role.
 * @param {object} o
 * @param {string} o.role       design actor, e.g. "model_1" (used for per-role model config: MODEL_1=haiku)
 * @param {string} o.system     role-specific system prompt
 * @param {string} o.prompt     user prompt built only from the representations in the preceding state
 * @param {object} o.schema     JSON schema of the expected output
 * @param {(out:any)=>any} [o.validate] throws on invalid output; return value replaces output
 * @param {number} [o.retries]  retries on failure/invalid output (default 1)
 */
export async function callModel({ role, system, prompt, schema, validate = (x) => x, retries = 1 }) {
  const provider = providers[process.env.MODEL_PROVIDER || 'claudeCli'];
  const model = process.env[role.toUpperCase()] || process.env.MODEL || undefined;
  let lastErr;
  let p = prompt;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const out = await provider({ system, prompt: p, schema, model });
      return validate(out);
    } catch (e) {
      lastErr = e;
      p = `${prompt}\n\nYour previous answer was rejected: ${e.message}. Answer again, following the schema exactly.`;
    }
  }
  throw new Error(`${role} failed: ${lastErr.message}`);
}
