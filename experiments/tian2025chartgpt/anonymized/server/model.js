// The single model-provider boundary. Every model step (model_1 select/expand, model_2 generate)
// goes through callModel. Swap this file to change provider.
//
// Current provider: the locally installed Claude Code CLI, run non-interactively:
//   claude -p <prompt> --output-format json --json-schema <schema> --tools "" ...
// with CLAUDECODE removed from the environment.
import { spawn } from 'node:child_process';
import os from 'node:os';

const CLI = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {object} opts
 * @param {string} opts.system   system prompt (role configuration of model_1 / model_2)
 * @param {string} opts.prompt   user prompt
 * @param {object} opts.schema   JSON schema for the structured output
 * @param {string} [opts.model]  model alias
 * @returns {Promise<any>} parsed structured output
 */
export async function callModel({ system, prompt, schema, model }) {
  if (process.env.MOCK_MODEL) {
    const { mockModel } = await import('./mock-model.js');
    return mockModel({ system, prompt, schema });
  }
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', system,
    '--tools', '',
    '--no-session-persistence',
  ];
  if (model) args.push('--model', model);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    // Run from a neutral directory so no project CLAUDE.md is picked up.
    const child = spawn(CLI, args, { env, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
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
  try { envelope = JSON.parse(stdout); } catch { throw new Error('model returned non-JSON envelope'); }
  if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output) return envelope.structured_output;
  // Fallback: parse JSON from the text result.
  const text = String(envelope.result || '');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('model returned no JSON');
  return JSON.parse(m[0]);
}

export const MODEL_1 = process.env.MODEL_1 || 'haiku';  // chart model (select / expand)
export const MODEL_2 = process.env.MODEL_2 || 'sonnet'; // training-data generator
