// The single model-provider seam. Every model step (model_1 classify, model_2 detect)
// goes through callModel(). Swap the body of this function to change provider.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 120000);

/**
 * @param {object} opts
 * @param {string} opts.prompt       the full prompt text
 * @param {string} [opts.imagePath]  absolute path of an image the model must look at
 * @param {string} [opts.model]      optional model alias for the CLI
 * @returns {Promise<any>} parsed JSON object produced by the model
 */
export async function callModel({ prompt, imagePath, model }) {
  const fullPrompt = imagePath
    ? `First use the Read tool to view the image file at ${imagePath}. Then answer.\n\n${prompt}`
    : prompt;
  const args = ['-p', fullPrompt, '--output-format', 'json'];
  if (imagePath) args.push('--allowedTools', 'Read');
  if (model) args.push('--model', model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model timeout')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 500)));
      else resolve(out);
    });
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('CLI did not return JSON'); }
  if (envelope.is_error) throw new Error(`model error: ${envelope.result}`);
  return extractJson(String(envelope.result ?? ''));
}

/** Pull the first JSON object out of a model reply (tolerates code fences / prose). */
export function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in model reply');
  return JSON.parse(body.slice(start, end + 1));
}
