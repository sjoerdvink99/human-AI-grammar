// The single provider boundary for every model step.
// Swap the body of callModel() to use another provider (e.g. an HTTP API).
import { spawn } from 'node:child_process';
import os from 'node:os';

const MODEL = process.env.HAI_MODEL || 'haiku';
const TIMEOUT_MS = Number(process.env.HAI_TIMEOUT_MS || 180000);

/**
 * Run one model call.
 * @param {string} prompt full prompt text
 * @param {object} [opts]
 * @param {object} [opts.schema] JSON schema the output must satisfy
 * @param {string} [opts.system] system prompt
 * @returns {Promise<any>} parsed structured output (or text when no schema)
 */
export function callModel(prompt, { schema, system } = {}) {
  const args = ['-p', '--output-format', 'json', '--tools', '', '--model', MODEL];
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  if (system) args.push('--system-prompt', system);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', d => (out += d));
    child.stderr.on('data', d => (err += d));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      let env;
      try { env = JSON.parse(out); } catch {
        return reject(new Error(`claude CLI returned non-JSON (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
      if (env.is_error) return reject(new Error(`claude CLI error: ${env.result || env.subtype}`));
      if (!schema) return resolve(env.result);
      if (env.structured_output !== undefined) return resolve(env.structured_output);
      try { resolve(JSON.parse(extractJson(env.result))); }
      catch { reject(new Error('Model output was not valid JSON')); }
    });
    child.stdin.end(prompt);
  });
}

function extractJson(text) {
  const m = String(text).match(/```(?:json)?\s*([\s\S]*?)```/);
  return m ? m[1] : text;
}
