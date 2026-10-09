// The single provider boundary. Every model step goes through callModel().
// Swap the implementation here to use another provider (e.g. the Anthropic API).
import { spawn } from 'node:child_process';

export const MODEL_ROLES = {
  // model_1: heavier generation (questionnaire, topics, additions, fixes)
  model_1: process.env.MODEL_1 || 'sonnet',
  // model_2: fast assistive steps (context suggestions, rewordings, quality checks)
  model_2: process.env.MODEL_2 || 'haiku',
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {{role:'model_1'|'model_2', system:string, prompt:string, schema:object}} req
 * @returns {Promise<any>} parsed structured output
 */
export async function callModel({ role, system, prompt, schema }) {
  if (process.env.MOCK_MODEL) {
    const { mockResponse } = await import('./mock.js');
    return mockResponse(schema, prompt);
  }
  const model = MODEL_ROLES[role];
  if (!model) throw new Error(`Unknown model role ${role}`);
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--model', model,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', system,
    '--json-schema', JSON.stringify(schema),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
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
  try { envelope = JSON.parse(stdout); } catch { throw new Error('Could not parse CLI output'); }
  if (envelope.is_error) throw new Error(`Model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output) return envelope.structured_output;
  // Fallback: extract a JSON object from the text result.
  const text = String(envelope.result || '');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Model returned no JSON');
  return JSON.parse(m[0]);
}
