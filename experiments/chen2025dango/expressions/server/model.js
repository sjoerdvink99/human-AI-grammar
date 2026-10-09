// The single provider boundary: every model step goes through callModel().
// Current provider: the local Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180000);

/**
 * callModel({ role, system, prompt, schema }) -> parsed JSON object matching schema
 * role: 'model_1' | 'model_2' | 'model_3' — selects an optional per-role model via env
 *       (MODEL_1, MODEL_2, MODEL_3; falls back to MODEL, then the CLI default).
 */
export async function callModel({ role, system, prompt, schema }) {
  if (process.env.MOCK_MODEL) {
    const { mockModel } = await import('./mock-model.js');
    return mockModel({ role, system, prompt, schema });
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', '', '--json-schema', JSON.stringify(schema)];
  const model = process.env[role?.toUpperCase()] || process.env.MODEL;
  if (model) args.push('--model', model);
  if (system) args.push('--system-prompt', system);

  const raw = await new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: process.env.MODEL_CWD || '/tmp' });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`model call timed out after ${TIMEOUT_MS} ms`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited with ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });

  let envelope;
  try { envelope = JSON.parse(raw); } catch { throw new Error('could not parse CLI output: ' + raw.slice(0, 300)); }
  if (envelope.is_error) throw new Error('model error: ' + String(envelope.result).slice(0, 300));
  if (envelope.structured_output && typeof envelope.structured_output === 'object') return envelope.structured_output;
  return extractJson(envelope.result);
}

export function extractJson(text) {
  const s = String(text ?? '');
  try { return JSON.parse(s); } catch { /* fall through */ }
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(s);
  if (fenced) { try { return JSON.parse(fenced[1]); } catch { /* fall through */ } }
  const start = s.indexOf('{'), end = s.lastIndexOf('}');
  if (start >= 0 && end > start) return JSON.parse(s.slice(start, end + 1));
  throw new Error('model did not return JSON');
}
