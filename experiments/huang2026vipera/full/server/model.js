// The single provider boundary. Every model step in the design (model_1 … model_5)
// goes through callModel(). To swap providers, reimplement this function only.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.system   system prompt (the model role's configuration)
 * @param {string} opts.prompt   user message, built only from the preceding state
 * @param {object} [opts.schema] JSON schema; when given, the structured object is returned
 * @param {string} [opts.model]  model alias, e.g. 'sonnet' | 'haiku' | 'opus'
 * @returns {Promise<any>} parsed object when schema is given, otherwise text
 */
export async function callModel({ system, prompt, schema, model = 'sonnet' }) {
  const args = [
    '-p', '--output-format', 'json',
    '--model', model,
    '--tools', '',
    '--no-session-persistence',
    '--strict-mcp-config',
    '--system-prompt', system,
  ];
  if (schema) args.push('--json-schema', JSON.stringify(schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('unparseable CLI output: ' + stdout.slice(0, 300)); }
  if (envelope.is_error) throw new Error('model error: ' + String(envelope.result).slice(0, 300));
  if (!schema) return String(envelope.result ?? '');
  if (envelope.structured_output) return envelope.structured_output;
  // Fallback: parse JSON out of the text result.
  const text = String(envelope.result ?? '');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('model returned no JSON');
  return JSON.parse(m[0]);
}

/** Run async tasks with a concurrency limit, preserving order. */
export async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      results[idx] = await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
  return results;
}
