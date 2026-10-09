// The single model-provider boundary. Every model step in the design calls callModel().
// Swap the implementation of runClaudeCli() to change provider.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const TMP_DIR = path.resolve(process.cwd(), '.tmp');
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 300_000);

/** Distinct model roles from the design (separate configurations). */
export const MODEL_ROLES = {
  // model_1 = vision-language model (perception and comprehension)
  model_1: {
    model: process.env.MODEL_1 || undefined,
    system:
      'You are a vision-language model that perceives mobile UI screenshots precisely. ' +
      'You report only what is actually visible on the screen and do not invent elements. ' +
      'Bounding boxes are percentages (0-100) of the image width and height, measured from the top-left corner.',
  },
  // model_2 = evaluator (projection: guidelines, gaps, root causes, critiques)
  model_2: {
    model: process.env.MODEL_2 || undefined,
    system:
      'You are an expert usability evaluator who does heuristic evaluation of mobile user interfaces. ' +
      'You ground every judgement in the supplied analyses and guidelines, you are specific and actionable, ' +
      'and you never refer to elements that do not appear in the supplied data.',
  },
};

/** Saves a data-URL image to a temp file that the model can Read. Returns the absolute path. */
export async function materializeImage(dataUrl) {
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/s.exec(dataUrl || '');
  if (!m) throw new Error('screenshot must be a base64 data URL of a PNG, JPEG, WEBP or GIF image');
  const buf = Buffer.from(m[2], 'base64');
  const hash = createHash('sha256').update(buf).digest('hex').slice(0, 16);
  await mkdir(TMP_DIR, { recursive: true });
  const file = path.join(TMP_DIR, `screenshot-${hash}.${m[1] === 'jpg' ? 'jpeg' : m[1]}`);
  await writeFile(file, buf);
  return file;
}

/**
 * callModel — one structured model call.
 * @param {object} p
 * @param {'model_1'|'model_2'} p.role  which model role from the design
 * @param {string} p.prompt             the operation's prompt (built from the preceding state only)
 * @param {object} p.schema             JSON schema for the structured output
 * @param {string} [p.image]            data URL of the screenshot, when it is part of the state
 * @returns {Promise<object>} the structured output
 */
export async function callModel({ role, prompt, schema, image }) {
  const cfg = MODEL_ROLES[role];
  if (!cfg) throw new Error(`unknown model role ${role}`);
  let fullPrompt = prompt;
  let imagePath;
  if (image) {
    imagePath = await materializeImage(image);
    fullPrompt = `First use the Read tool to view the mobile UI screenshot at this path: ${imagePath}\n\n${prompt}`;
  }
  return runClaudeCli({ prompt: fullPrompt, system: cfg.system, model: cfg.model, schema, imagePath });
}

function runClaudeCli({ prompt, system, model, schema, imagePath }) {
  const args = ['-p', prompt, '--output-format', 'json', '--json-schema', JSON.stringify(schema),
    '--append-system-prompt', system];
  if (imagePath) args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', path.dirname(imagePath));
  else args.push('--tools', '');
  if (model) args.push('--model', model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch {
        return reject(new Error(`model CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error) return reject(new Error(`model error: ${String(parsed.result || parsed.subtype).slice(0, 500)}`));
      if (parsed.structured_output) return resolve(parsed.structured_output);
      // Fallback: extract JSON from the text result
      const text = String(parsed.result || '');
      const s = text.indexOf('{'); const e = text.lastIndexOf('}');
      if (s >= 0 && e > s) { try { return resolve(JSON.parse(text.slice(s, e + 1))); } catch { /* fallthrough */ } }
      reject(new Error('model returned no structured output'));
    });
  });
}
