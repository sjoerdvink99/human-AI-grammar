// The single model-provider function. Swap the body to change providers.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';

const MODEL = process.env.MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 120000);

/**
 * Call the model with a prompt and a JSON schema; resolves to the parsed structured output.
 * @param {string} prompt
 * @param {object} schema JSON schema the output must follow
 * @param {{system?: string}} [opts]
 */
export function callModel(prompt, schema, opts = {}) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--model', MODEL, '--tools', '', '--json-schema', JSON.stringify(schema)];
  if (opts.system) args.push('--append-system-prompt', opts.system);
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const res = JSON.parse(out);
        if (res.is_error) return reject(new Error(res.result || 'model error'));
        if (res.structured_output) return resolve(res.structured_output);
        const text = String(res.result || '').replace(/^```(?:json)?\s*|\s*```$/g, '');
        resolve(JSON.parse(text));
      } catch (e) {
        reject(new Error(`model call failed (exit ${code}): ${err.slice(0, 400) || out.slice(0, 400) || e.message}`));
      }
    });
    child.stdin.end(prompt);
  });
}
