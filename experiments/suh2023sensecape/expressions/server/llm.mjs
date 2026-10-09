// The single model-provider function. Every [model_* generate]~ step goes through
// callModel(). To swap providers (e.g. the Anthropic API), replace this function only.
import { spawn } from 'node:child_process';

/** Model roles from the design: model_1 answers/explains, model_2 abstracts/brainstorms. */
export const MODEL_ROLES = {
  model_1: process.env.MODEL_1 || 'sonnet',
  model_2: process.env.MODEL_2 || 'haiku',
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {{role: 'model_1'|'model_2', system: string, prompt: string, schema?: object}} req
 * @returns {Promise<{text: string, data: any}>} raw text and (if a schema was given) parsed JSON
 */
export function callModel({ role, system, prompt, schema }) {
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--model', MODEL_ROLES[role] ?? MODEL_ROLES.model_1,
    '--system-prompt', system,
    '--tools', '',
    '--no-session-persistence',
  ];
  if (schema) args.push('--json-schema', JSON.stringify(schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: process.env.MODEL_CWD || '/tmp', stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch {
        return reject(new Error(`Model CLI returned non-JSON output (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
      if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result || parsed.subtype}`));
      const text = typeof parsed.result === 'string' ? parsed.result : '';
      let data = parsed.structured_output;
      if (schema && data === undefined) {
        try { data = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { data = undefined; }
        if (data === undefined) return reject(new Error('Model did not return valid JSON'));
      }
      resolve({ text, data });
    });
  });
}
