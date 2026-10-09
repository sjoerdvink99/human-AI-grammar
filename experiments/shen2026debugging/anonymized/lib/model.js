// The single provider boundary for every model step.
// Swap the body of callModel() to use another provider; callers only depend on
// ({ role, system, prompt, schema, images }) -> parsed JSON matching `schema`.
import { spawn } from 'node:child_process';
import path from 'node:path';

export const DATA_DIR = path.resolve('data');

/**
 * Distinct model roles from the design.
 * model_1: the vision-language "translator" (P1).
 * model_2: the designer / front-end coder (P2, P3, P4).
 */
export const MODEL_ROLES = {
  model_1: {
    model: process.env.MODEL_1 || '',
    system:
      'You are a design analyst. You look at reference images, existing code and a short request, ' +
      'and translate them into a precise written design brief. Always answer with JSON only.',
  },
  model_2: {
    model: process.env.MODEL_2 || '',
    system:
      'You are a senior product designer and front-end engineer who writes self-contained HTML/CSS pages. ' +
      'Always answer with JSON only, matching the requested schema exactly.',
  },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

export async function callModel({ role = 'model_2', prompt, schema, images = [] }) {
  const cfg = MODEL_ROLES[role];
  const args = ['-p', '--output-format', 'json', '--system-prompt', cfg.system];
  if (cfg.model) args.push('--model', cfg.model);
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  let fullPrompt = prompt;
  if (images.length) {
    // The CLI sees images through its Read tool; confine it to the data dir.
    args.push('--tools', 'Read', '--allowedTools', 'Read');
    fullPrompt +=
      '\n\nImage files to look at (open each with the Read tool before answering):\n' +
      images.map((p) => '- ' + path.resolve(p)).join('\n');
  } else {
    args.push('--tools', '');
  }

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const out = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: DATA_DIR, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('model call timed out'));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout) return reject(new Error(`claude exited ${code}: ${stderr.slice(0, 500)}`));
      resolve(stdout);
    });
    child.stdin.end(fullPrompt);
  });

  let envelope;
  try {
    envelope = JSON.parse(out);
  } catch {
    throw new Error('model returned non-JSON envelope: ' + out.slice(0, 300));
  }
  if (envelope.is_error) throw new Error('model error: ' + (envelope.result || envelope.subtype));
  if (envelope.structured_output) return envelope.structured_output;
  return extractJson(envelope.result || '');
}

export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf('}'), body.lastIndexOf(']')) + 1));
}
