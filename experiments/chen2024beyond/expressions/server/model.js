// The single provider boundary for every model step. Swap the body of `callModel`
// (e.g. for the Anthropic API or an image model) without touching the pipeline.
import { spawn } from 'node:child_process';

/**
 * Model roles in the design. model_1 is the analogy/text model, model_2 the illustration model.
 * Each role has its own system prompt and configuration.
 */
export const MODEL_ROLES = {
  model_1: {
    system:
      'You are a careful data-communication assistant who helps journalists explain numbers with concrete analogies. ' +
      'You are precise with quantities and units and you answer only with the requested JSON.',
    model: process.env.MODEL_1 || '',
  },
  model_2: {
    system:
      'You are an illustrator who draws clean, flat, vector infographic elements as standalone SVG. ' +
      'You answer only with the requested JSON.',
    model: process.env.MODEL_2 || '',
  },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * Run one model call and return its structured output.
 * @param {{ role: 'model_1' | 'model_2', prompt: string, schema: object }} req
 * @returns {Promise<any>}
 */
export async function callModel({ role, prompt, schema }) {
  const cfg = MODEL_ROLES[role];
  const args = [
    '-p',
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
    '--system-prompt', cfg.system,
    '--tools', '',
  ];
  if (cfg.model) args.push('--model', cfg.model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });

  let envelope;
  try {
    envelope = JSON.parse(/** @type {string} */ (stdout));
  } catch {
    throw new Error(`Could not parse CLI output: ${String(stdout).slice(0, 300)}`);
  }
  if (envelope.is_error) throw new Error(`Model error: ${envelope.result || envelope.subtype}`);
  if (envelope.structured_output) return envelope.structured_output;
  return extractJson(envelope.result ?? '');
}

/** Fallback: pull the first JSON object out of free text. */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model did not return JSON');
  return JSON.parse(body.slice(start, end + 1));
}
