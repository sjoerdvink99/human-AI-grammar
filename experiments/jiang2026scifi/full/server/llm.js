// The single model-provider boundary. Every model step in the design
// (model_1 extract / expand / generate, model_2 evaluate) goes through callModel().
// Swap the body of `providers.claudeCli` (or set MODEL_PROVIDER) to change provider.
import { spawn } from 'node:child_process';

// Distinct model roles from the design ("model_1", "model_2") get separate configs.
export const MODEL_ROLES = {
  model_1: { model: process.env.MODEL_1 || 'sonnet' },
  model_2: { model: process.env.MODEL_2 || 'sonnet' },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {object} req
 * @param {'model_1'|'model_2'} req.role  actor instance from the design
 * @param {string} req.system             system prompt for this operation
 * @param {string} req.prompt             user prompt built from the preceding state only
 * @param {object} req.schema             JSON Schema of the expected output
 * @returns {Promise<object>} parsed structured output
 */
export async function callModel(req) {
  const provider = providers[process.env.MODEL_PROVIDER || 'claudeCli'];
  if (!provider) throw new Error(`Unknown MODEL_PROVIDER ${process.env.MODEL_PROVIDER}`);
  return provider(req);
}

// Test hook: lets tests replace the provider without spawning processes.
export const providers = {
  claudeCli: callClaudeCli,
};

function callClaudeCli({ role, system, prompt, schema }) {
  const cfg = MODEL_ROLES[role] || MODEL_ROLES.model_1;
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--model', cfg.model,
    '--system-prompt', system,
    '--json-schema', JSON.stringify(schema),
    '--tools', '',
    '--no-session-persistence',
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let envelope;
      try { envelope = JSON.parse(out); } catch {
        return reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (envelope.is_error) return reject(new Error(`Model error: ${envelope.result || envelope.subtype}`));
      if (envelope.structured_output) return resolve(envelope.structured_output);
      try { resolve(parseJsonLoose(envelope.result)); } catch (e) { reject(e); }
    });
  });
}

export function parseJsonLoose(text) {
  if (typeof text !== 'string') throw new Error('Model returned no text');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('Model output contained no JSON');
  return JSON.parse(body.slice(start));
}
