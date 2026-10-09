// The single provider boundary. Every model step (model_1 … model_6) calls callModel().
// To swap providers, re-implement this function; callers depend only on its contract:
//   callModel({ role, system, prompt, schema, imagePath }) -> Promise<object>  (validated against schema shape by caller)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';

const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);
// Optional per-role model override, e.g. MODEL_model_4=sonnet
function modelFor(role) {
  return process.env[`MODEL_${role}`] || process.env.CLAUDE_MODEL || '';
}

export async function callModel({ role, system, prompt, schema, imagePath }) {
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--no-session-persistence',
    '--system-prompt', system,
  ];
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  if (imagePath) {
    // The vision step reads the image file with the Read tool, confined to its directory.
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', dirname(imagePath));
  } else {
    args.push('--tools', '');
  }
  const model = modelFor(role);
  if (model) args.push('--model', model);

  const env = { ...process.env };
  delete env.CLAUDECODE;
  const cwd = mkdtempSync(join(tmpdir(), 'sysx-'));

  try {
    const stdout = await new Promise((resolve, reject) => {
      const child = spawn(CLAUDE_BIN, args, { env, cwd, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '', err = '';
      const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error(`${role}: model call timed out`)); }, TIMEOUT_MS);
      child.stdout.on('data', d => (out += d));
      child.stderr.on('data', d => (err += d));
      child.on('error', e => { clearTimeout(timer); reject(e); });
      child.on('close', code => {
        clearTimeout(timer);
        if (code !== 0 && !out) reject(new Error(`${role}: claude exited ${code}: ${err.slice(0, 500)}`));
        else resolve(out);
      });
    });
    const envelope = JSON.parse(stdout);
    if (envelope.is_error) throw new Error(`${role}: ${envelope.result || 'model error'}`);
    if (schema) {
      if (envelope.structured_output) return envelope.structured_output;
      return parseJsonLoose(envelope.result);
    }
    return { text: String(envelope.result ?? '') };
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

export function parseJsonLoose(text) {
  const s = String(text ?? '');
  try { return JSON.parse(s); } catch { /* fall through */ }
  const m = s.match(/\{[\s\S]*\}/);
  if (m) return JSON.parse(m[0]);
  throw new Error('Model did not return JSON');
}
