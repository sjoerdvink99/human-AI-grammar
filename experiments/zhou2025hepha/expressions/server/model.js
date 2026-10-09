// The single provider boundary for every model step. Swap this function to use
// another provider; callers pass a prompt plus image file paths and get parsed JSON.
import { spawn } from 'node:child_process';
import path from 'node:path';

/**
 * @param {{prompt: string, imagePaths?: string[], model?: string, timeoutMs?: number}} req
 * @returns {Promise<any>} JSON object parsed from the model's reply
 */
export async function callModel({ prompt, imagePaths = [], model, timeoutMs = 300000 }) {
  const dirs = [...new Set(imagePaths.map((p) => path.dirname(path.resolve(p))))];
  const fullPrompt = imagePaths.length
    ? `${prompt}\n\nUse the Read tool to view each image file:\n${imagePaths.map((p) => `- ${path.resolve(p)}`).join('\n')}`
    : prompt;
  const args = ['-p', fullPrompt, '--output-format', 'json', '--allowedTools', 'Read'];
  for (const d of dirs) args.push('--add-dir', d);
  if (model) args.push('--model', model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  const stdout = await new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('model call timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 2000)));
      else resolve(out);
    });
  });

  let envelope;
  try { envelope = JSON.parse(stdout); } catch { throw new Error('CLI did not return JSON'); }
  if (envelope.is_error) throw new Error(`model error: ${envelope.result}`);
  return parseJsonReply(String(envelope.result ?? ''));
}

/** Pull the first JSON object out of a text reply (tolerates code fences / prose). */
export function parseJsonReply(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error(`no JSON object in model reply: ${text.slice(0, 300)}`);
  return JSON.parse(body.slice(start, end + 1));
}
