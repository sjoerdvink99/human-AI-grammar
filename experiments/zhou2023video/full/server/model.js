// The single provider function for every model step (model_1 … model_5).
// It currently runs the local Claude Code CLI (`claude -p --output-format json`) with the
// CLAUDECODE environment variable removed. To swap the provider, re-implement callModel.

import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 300000);

function runCli(prompt, { allowImages, cwd }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', prompt, '--output-format', 'json', '--model', CLAUDE_MODEL];
    if (allowImages) args.push('--allowedTools', 'Read');
    const child = spawn(CLAUDE_BIN, args, { env, cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`Model error: ${String(env.result).slice(0, 500)}`));
        resolve(String(env.result ?? ''));
      } catch {
        reject(new Error(`Unparseable CLI output: ${out.slice(0, 300)}`));
      }
    });
  });
}

export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON found in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Call a model with a role-specific system description, a task prompt, optional image
 * paths, and a validator that turns raw JSON into a typed value (or throws).
 * Retries once with the validation error appended.
 */
export async function callModel({ role, task, images = [], validate, retries = 1, cwd }) {
  let feedback = '';
  for (let attempt = 0; attempt <= retries; attempt++) {
    const imageList = images.length
      ? `\n\nInput frames (open each with the Read tool, in order):\n${images.map((p, i) => `  frame ${i}: ${p}`).join('\n')}`
      : '';
    const prompt = `${role}\n\n${task}${imageList}${feedback}\n\nRespond with a single JSON object only — no prose, no markdown fences.`;
    const text = await runCli(prompt, { allowImages: images.length > 0, cwd });
    try {
      return validate(extractJson(text));
    } catch (e) {
      feedback = `\n\nYour previous answer was rejected: ${e.message}. Fix it and answer again.`;
      if (attempt === retries) throw new Error(`Invalid model output: ${e.message}`);
    }
  }
}
