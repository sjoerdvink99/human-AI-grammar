// The single swappable model provider. Every model step goes through callModel().
import { spawn } from 'node:child_process';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 240000);

/**
 * Call a language model and return a parsed JSON object.
 * Provider: local Claude Code CLI (`claude -p --output-format json`).
 * @param {{system?:string, prompt:string, schema?:object, model?:string}} req
 * @returns {Promise<object>}
 */
export async function callModel({ system, prompt, schema, model }) {
  if (process.env.MODEL_PROVIDER === 'mock') return mockProvider({ prompt, schema });
  return claudeCliProvider({ system, prompt, schema, model });
}

function claudeCliProvider({ system, prompt, schema, model }) {
  const args = ['-p', '--output-format', 'json', '--tools', ''];
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  if (system) args.push('--system-prompt', system);
  if (model || process.env.CLAUDE_MODEL) args.push('--model', model || process.env.CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`Could not start claude CLI: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let env;
      try { env = JSON.parse(out); } catch { return reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`)); }
      if (env.is_error) return reject(new Error(`Model error: ${String(env.result).slice(0, 500)}`));
      if (env.structured_output && typeof env.structured_output === 'object') return resolve(env.structured_output);
      try { resolve(parseJsonLoose(env.result)); } catch (e) { reject(new Error(`Model did not return JSON: ${String(env.result).slice(0, 300)}`)); }
    });
    child.stdin.end(prompt);
  });
}

export function parseJsonLoose(text) {
  const s = String(text ?? '').trim();
  try { return JSON.parse(s); } catch { /* fall through */ }
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) return JSON.parse(fence[1]);
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) return JSON.parse(s.slice(a, b + 1));
  throw new Error('no JSON found');
}

/** Offline provider for tests: echoes the input layout back, shifted slightly. */
function mockProvider({ prompt }) {
  const m = prompt.match(/<layout>([\s\S]*?)<\/layout>/);
  const layout = m ? JSON.parse(m[1]) : { objects: [] };
  return { objects: layout.objects.map((o) => ({ ...o, x: o.x + 0.1 })) };
}
