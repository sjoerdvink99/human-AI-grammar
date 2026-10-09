// The single swap point for model providers.
// callModel({ role, system, prompt, schema, imagePath, mock }) -> parsed JSON object matching `schema`.
import { spawn } from 'node:child_process';
import path from 'node:path';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 6 * 60 * 1000);

// Distinct configurations per model role in the design (model_1, model_2).
export const MODEL_ROLES = {
  model_1: { model: process.env.MODEL_1 || '' },
  model_2: { model: process.env.MODEL_2 || '' },
};

export async function callModel({ role, system, prompt, schema, imagePath, mock }) {
  const provider = process.env.MODEL_PROVIDER || 'claude-cli';
  if (provider === 'mock') {
    if (!mock) throw new Error('mock provider requires a mock() for this step');
    return mock();
  }
  if (provider === 'claude-cli') return callClaudeCli({ role, system, prompt, schema, imagePath });
  throw new Error(`Unknown MODEL_PROVIDER ${provider}`);
}

function callClaudeCli({ role, system, prompt, schema, imagePath }) {
  const cfg = MODEL_ROLES[role] || {};
  const args = ['-p', '--output-format', 'json', '--system-prompt', system, '--json-schema', JSON.stringify(schema)];
  if (imagePath) {
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', path.dirname(imagePath));
  } else {
    args.push('--tools', '');
  }
  if (cfg.model) args.push('--model', cfg.model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const fullPrompt = imagePath
    ? `The UI screenshot is the image file at: ${imagePath}\nUse the Read tool to view it before answering.\n\n${prompt}`
    : prompt;

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: imagePath ? path.dirname(imagePath) : process.cwd() });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let envelope;
      try { envelope = JSON.parse(out); } catch {
        return reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (envelope.is_error) return reject(new Error(`claude CLI error: ${envelope.result || envelope.subtype}`));
      if (envelope.structured_output) return resolve(envelope.structured_output);
      try { resolve(extractJson(envelope.result)); } catch (e) { reject(e); }
    });
    child.stdin.end(fullPrompt);
  });
}

export function extractJson(text) {
  if (typeof text !== 'string') throw new Error('Model returned no text');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('Model output contained no JSON');
  return JSON.parse(body.slice(start));
}
