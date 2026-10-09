// The single model-provider boundary. Every [model_n op] goes through callModel().
// Provider: local Claude Code CLI (`claude -p --output-format json`), started without CLAUDECODE.
// To swap providers, replace callModel's body; callers pass a role, a prompt, image paths and a zod schema.
import { spawn } from 'node:child_process';
import { PATHS } from './paths.js';

/** Distinct model roles from the design (model_1 … model_5), each with its own configuration. */
export const MODEL_ROLES = {
  model_1: {
    model: process.env.MODEL_1,
    system: 'You are a fashion style analyst. You describe images as numeric style vectors. You are precise and consistent across images.',
  },
  model_2: {
    model: process.env.MODEL_2,
    system: 'You are a garment specialist and personal stylist. You judge colour palettes for people and you locate construction landmarks on garment photos.',
  },
  model_3: {
    model: process.env.MODEL_3,
    system: 'You are a segmentation model. You outline the main garment in a product photo as a tight polygon.',
  },
  model_4: {
    model: process.env.MODEL_4,
    system: 'You are a human pose estimator. You locate body joints in full-body photos.',
  },
  model_5: {
    model: process.env.MODEL_5,
    system: 'You are a human parsing model. You locate body parts in full-body photos as bounding boxes.',
  },
};

function runCli(args, prompt, timeoutMs) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { cwd: PATHS.data, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`model call timed out after ${timeoutMs / 1000}s`)); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      resolve(out);
    });
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON object out of a model reply (tolerates code fences and prose). */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object in model reply');
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Call a model role with a prompt and optional images; returns schema-validated JSON.
 * @param {keyof MODEL_ROLES} role
 * @param {{prompt: string, images?: {label: string, path: string}[], schema: import('zod').ZodTypeAny, timeoutMs?: number}} req
 */
export async function callModel(role, { prompt, images = [], schema, timeoutMs = 240000 }) {
  const cfg = MODEL_ROLES[role];
  if (!cfg) throw new Error(`unknown model role ${role}`);
  const imageBlock = images.length
    ? 'Images (open each one with the Read tool before answering):\n' + images.map((im) => `- ${im.label}: ${im.path}`).join('\n') + '\n\n'
    : '';
  const fullPrompt = `${imageBlock}${prompt}\n\nReply with ONLY a single JSON object, no prose, no code fences.`;
  const args = ['-p', '--output-format', 'json', '--allowedTools', 'Read', '--append-system-prompt', cfg.system];
  if (cfg.model) args.push('--model', cfg.model);

  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await runCli(args, attempt ? fullPrompt + '\nYour previous reply was invalid: ' + lastErr.message : fullPrompt, timeoutMs);
      const envelope = JSON.parse(raw);
      if (envelope.is_error) throw new Error('model error: ' + String(envelope.result).slice(0, 300));
      const parsed = schema.safeParse(extractJson(String(envelope.result ?? '')));
      if (!parsed.success) throw new Error('output failed validation: ' + parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
      return parsed.data;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}
