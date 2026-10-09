// The single provider boundary. Every model step goes through callModel().
// Current provider: the local Claude Code CLI (`claude -p --output-format json`).
// To swap providers, reimplement this function with the same signature.
import { spawn } from 'node:child_process';

/**
 * @param {object} opts
 * @param {string} opts.system   system prompt for this model role
 * @param {string} opts.prompt   user prompt (may reference image file paths)
 * @param {string[]} [opts.images] absolute paths of images the model must look at
 * @param {object} opts.schema   JSON schema of the expected structured output
 * @param {string} opts.cwd      working directory (contains the images)
 * @param {number} [opts.timeoutMs]
 * @returns {Promise<object>} the structured output
 */
export async function callModel({ system, prompt, images = [], schema, cwd, timeoutMs = 240000 }) {
  const imageNote = images.length
    ? `\n\nBefore answering, use the Read tool to view each of these image files:\n${images.map((p) => `- ${p}`).join('\n')}`
    : '';
  const args = [
    '-p', prompt + imageNote,
    '--output-format', 'json',
    '--system-prompt', system,
    '--json-schema', JSON.stringify(schema),
    '--tools', 'Read',
    '--allowedTools', 'Read',
    '--no-session-persistence',
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('model returned non-JSON envelope'); }
  if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
  if (envelope.structured_output) return envelope.structured_output;
  // Fallback: pull a JSON object out of the text result.
  const text = String(envelope.result || '');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('model returned no structured output');
  return JSON.parse(m[0]);
}
