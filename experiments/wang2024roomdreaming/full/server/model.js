// @ts-check
// The single model-provider boundary. Every model step (model_1..model_4) calls
// callModel(); swap this function to change provider (e.g. a real segmentation,
// depth or diffusion service, or the Anthropic API).
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * @param {object} opts
 * @param {string} opts.role        which design actor this is (model_1 … model_4), for logs
 * @param {string} opts.system      system prompt for this model role
 * @param {string} opts.prompt      user prompt
 * @param {string[]} [opts.imagePaths] absolute paths of images the model may Read
 * @param {string} [opts.model]     optional model alias (env overrides per role)
 * @returns {Promise<string>} the model's text result
 */
export async function callModel({ role, system, prompt, imagePaths = [], model }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const args = ['-p', '--output-format', 'json', '--system-prompt', system];
  const chosen = process.env[`MODEL_${role.toUpperCase()}`] || process.env.CLAUDE_MODEL || model;
  if (chosen) args.push('--model', chosen);
  if (imagePaths.length) {
    // Vision: let the model open only the image files via its Read tool.
    args.push('--tools', 'Read', '--allowedTools', 'Read');
    const dirs = [...new Set(imagePaths.map((p) => p.replace(/\/[^/]*$/, '')))];
    args.push('--add-dir', ...dirs);
    prompt = `${prompt}\n\nUse the Read tool to view these image file(s) first:\n${imagePaths.join('\n')}`;
  } else {
    args.push('--tools', '');
  }

  const started = Date.now();
  const out = await new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${role}: model call timed out`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !stdout) reject(new Error(`${role}: claude exited ${code}: ${stderr.slice(0, 500)}`));
      else resolve(stdout);
    });
    child.stdin.end(prompt);
  });

  /** @type {any} */
  let parsed;
  try {
    parsed = JSON.parse(String(out));
  } catch {
    throw new Error(`${role}: could not parse CLI output`);
  }
  if (parsed.is_error) throw new Error(`${role}: ${parsed.result || parsed.subtype || 'model error'}`);
  console.log(`[model] ${role} done in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return String(parsed.result ?? '');
}
