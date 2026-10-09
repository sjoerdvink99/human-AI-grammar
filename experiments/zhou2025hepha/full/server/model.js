// The single model-provider function. Every model step goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap the body of callModel() to
// use another provider (e.g. an HTTP API) without touching the callers.
import { spawn } from 'node:child_process';

/**
 * @param {object} req
 * @param {string} req.prompt          full prompt text
 * @param {object} [req.schema]        JSON Schema the output must follow
 * @param {string} [req.model]         model alias, e.g. "haiku", "sonnet", "opus"
 * @param {string} [req.cwd]           working directory (image files are read relative to it)
 * @param {string[]} [req.tools]       tools the model may use (e.g. ["Read"] to look at images)
 * @param {number} [req.timeoutMs]
 * @returns {Promise<{output:any, costUsd:number|null}>}
 */
export async function callModel({ prompt, schema, model = 'haiku', cwd = process.cwd(), tools = [], timeoutMs = 180000 }) {
  const args = ['-p', prompt, '--output-format', 'json', '--model', model];
  args.push('--tools', tools.length ? tools.join(',') : '');
  if (tools.length) args.push('--allowedTools', ...tools);
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`model call timed out after ${timeoutMs} ms`)); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error(`unparseable CLI output: ${stdout.slice(0, 300)}`); }
  if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
  let output = envelope.structured_output;
  if (output === undefined) {
    const text = String(envelope.result ?? '');
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('model returned no JSON');
    output = JSON.parse(m[0]);
  }
  return { output, costUsd: envelope.total_cost_usd ?? null };
}
