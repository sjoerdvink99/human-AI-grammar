// The single model-provider boundary. Every [model …] step in the design goes through callModel().
// Swap this function to change provider (e.g. the Anthropic API) without touching the operations.
import { spawn } from 'node:child_process';
import os from 'node:os';

const MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);

/**
 * Ask the model for a JSON answer.
 * @param {{system: string, prompt: string, model?: string}} req
 * @returns {Promise<any>} parsed JSON returned by the model
 */
export async function callModel({ system, prompt, model = MODEL }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--model', model,
    '--system-prompt', system,
    '--tools', '',
    '--no-session-persistence',
    '--setting-sources', '',
    '--strict-mcp-config',
  ];
  const raw = await new Promise((resolve, reject) => {
    // Run from the temp dir so no project CLAUDE.md leaks into the context.
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
  });
  let envelope;
  try { envelope = JSON.parse(raw); } catch { throw new Error('CLI did not return JSON: ' + raw.slice(0, 300)); }
  if (envelope.is_error) throw new Error('model error: ' + String(envelope.result).slice(0, 300));
  return parseJsonLoose(String(envelope.result ?? ''));
}

/** Extract a JSON value from model text (tolerates code fences and surrounding prose). */
export function parseJsonLoose(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = (fenced ? fenced[1] : text).trim();
  try { return JSON.parse(body); } catch {}
  const start = body.search(/[[{]/);
  if (start >= 0) {
    const open = body[start], close = open === '{' ? '}' : ']';
    const end = body.lastIndexOf(close);
    if (end > start) return JSON.parse(body.slice(start, end + 1));
  }
  throw new Error('model output was not JSON: ' + text.slice(0, 200));
}
