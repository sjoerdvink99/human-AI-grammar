// The single model-provider boundary. Every model step in the design calls callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import { mkdtemp, copyFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/** Extract the first JSON object/array from model text. */
export function parseJsonFromText(text) {
  if (typeof text !== 'string') throw new Error('model returned no text');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[\[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  if (end < start) throw new Error('unterminated JSON in model output');
  return JSON.parse(body.slice(start, end + 1));
}

function runCli(prompt, cwd, allowRead) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', prompt, '--output-format', 'json'];
    if (allowRead) args.push('--allowedTools', 'Read');
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn(CLAUDE_BIN, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`model error: ${env.result}`));
        resolve(env.result);
      } catch (e) { reject(new Error('could not parse CLI output: ' + e.message)); }
    });
  });
}

/**
 * Call a model and return validated JSON.
 * @param {object} o
 * @param {string} o.prompt  task prompt (should demand JSON only)
 * @param {string[]} [o.images] absolute image paths the model may look at
 * @param {(v:any)=>any} [o.validate] throws on invalid output, returns cleaned value
 * @param {number} [o.retries] extra attempts on invalid output
 */
export async function callModel({ prompt, images = [], validate = (v) => v, retries = 1 }) {
  const dir = await mkdtemp(path.join(tmpdir(), 'fignarr-'));
  try {
    const names = [];
    for (const [i, img] of images.entries()) {
      const name = `image_${i}${path.extname(img) || '.png'}`;
      await copyFile(img, path.join(dir, name));
      names.push(name);
    }
    const imageNote = names.length
      ? `First use the Read tool to look at the image file(s): ${names.map((n) => './' + n).join(', ')}.\n\n`
      : '';
    let full = imageNote + prompt + '\n\nRespond with JSON only, no prose and no code fences.';
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const text = await runCli(full, dir, names.length > 0);
        return validate(parseJsonFromText(text));
      } catch (e) {
        lastErr = e;
        full += `\n\nYour previous answer was invalid (${e.message}). Return corrected JSON only.`;
      }
    }
    throw lastErr;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
