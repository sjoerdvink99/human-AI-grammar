// The single model entry point. Swap the provider by replacing `callModel`.
// Current provider: the locally installed Claude Code CLI in print mode.
import { spawn } from 'node:child_process';
import path from 'node:path';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240_000);

/**
 * @param {object} req
 * @param {string} req.system   role / task instructions
 * @param {string} req.prompt   user content built only from the preceding state
 * @param {object} req.schema   JSON schema for the structured output
 * @param {string} [req.imagePath] absolute path of an image the model must look at
 * @returns {Promise<object>} the structured output
 */
export async function callModel({ system, prompt, schema, imagePath }) {
  let fullPrompt = prompt;
  const args = ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema),
    '--append-system-prompt', system];
  if (imagePath) {
    fullPrompt = `First use the Read tool to view the image at ${imagePath}. Then do the task.\n\n${prompt}`;
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', path.dirname(imagePath));
  } else {
    args.push('--tools', '');
  }
  if (process.env.MODEL_NAME) args.push('--model', process.env.MODEL_NAME);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, {
      env, cwd: imagePath ? path.dirname(imagePath) : process.cwd(), stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(fullPrompt);
  });

  let parsed;
  try { parsed = JSON.parse(stdout); } catch { throw new Error('Model returned non-JSON envelope'); }
  if (parsed.is_error) throw new Error(`Model error: ${parsed.result || parsed.subtype}`);
  if (parsed.structured_output) return parsed.structured_output;
  try { return JSON.parse(parsed.result); } catch { throw new Error('Model output was not valid JSON'); }
}
