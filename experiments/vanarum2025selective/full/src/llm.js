// Single provider boundary: every model step goes through callModel().
// Swap this implementation to change provider (e.g. Anthropic API).
import { spawn } from 'node:child_process';
import os from 'node:os';

const MODEL = process.env.MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * Call the model with a system prompt and user prompt; returns the text reply.
 * @param {{system: string, prompt: string}} req
 * @returns {Promise<string>}
 */
export function callModel({ system, prompt }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p', prompt,
      '--output-format', 'json',
      '--model', MODEL,
      '--system-prompt', system,
      '--tools', '',
    ];
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result || parsed.subtype}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${err || out}`.slice(0, 800)));
      }
    });
  });
}

/** Extract the first JSON object from model text (tolerates code fences). */
export function parseJsonReply(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model reply contained no JSON object');
  return JSON.parse(body.slice(start, end + 1));
}
