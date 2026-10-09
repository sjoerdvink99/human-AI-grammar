// The single provider boundary. Every model step in the design goes through callModel().
// Swap the body of callModel() to use another provider (e.g. an HTTP API) without touching callers.
import { spawn } from 'node:child_process';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * Model roles from the design. model_1 = writer/tutor (text), model_2 = illustrator (SVG).
 * Each role has its own configuration; callers add a step-specific system prompt.
 */
export const MODEL_ROLES = {
  model_1: { model: process.env.MODEL_1 || undefined },
  model_2: { model: process.env.MODEL_2 || undefined },
};

// Test hook: lets tests replace the provider with a stub.
let override = null;
export function setModelProvider(fn) { override = fn; }

/**
 * @param {{role: 'model_1'|'model_2', system: string, prompt: string}} req
 * @returns {Promise<string>} the model's text output
 */
export async function callModel({ role, system, prompt }) {
  if (override) return override({ role, system, prompt });
  const cfg = MODEL_ROLES[role];
  if (!cfg) throw new Error(`Unknown model role ${role}`);

  const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', system];
  if (cfg.model) args.push('--model', cfg.model);

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: process.env.MODEL_CWD || '/tmp', stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch {
        return reject(new Error(`Model CLI returned non-JSON output (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`Model error: ${String(parsed.result || err).slice(0, 400)}`));
      }
      resolve(parsed.result);
    });
    child.stdin.end(prompt);
  });
}

/** Extract and parse the first JSON object in a model reply. */
export function parseJsonReply(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model reply contained no JSON object');
  return JSON.parse(body.slice(start, end + 1));
}
