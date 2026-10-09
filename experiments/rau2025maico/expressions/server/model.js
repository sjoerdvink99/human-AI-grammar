// The single model entry point. Swap providers here (MODEL_PROVIDER env var).
import { spawn } from 'node:child_process';

/**
 * Call a model with a system prompt, user prompt and JSON schema; resolves to
 * the parsed structured output.
 * @param {{system:string, prompt:string, schema:object, timeoutMs?:number}} req
 */
export async function callModel(req) {
  const provider = process.env.MODEL_PROVIDER || 'claude';
  if (provider === 'claude') return callClaudeCli(req);
  if (provider === 'mock') return callMock(req);
  throw new Error(`Unknown MODEL_PROVIDER ${provider}`);
}

function callClaudeCli({ system, prompt, schema, timeoutMs = 300000 }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p',
      '--output-format', 'json',
      '--tools', '',
      '--system-prompt', system,
      '--json-schema', JSON.stringify(schema),
    ];
    if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGTERM'); reject(new Error('Model call timed out')); }, timeoutMs);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      try {
        const res = JSON.parse(out);
        if (res.is_error) return reject(new Error(`Model error: ${res.result || res.subtype}`));
        if (res.structured_output) return resolve(res.structured_output);
        const m = /\{[\s\S]*\}/.exec(res.result || '');
        if (m) return resolve(JSON.parse(m[0]));
        reject(new Error('Model returned no JSON'));
      } catch (e) {
        reject(new Error(`claude CLI failed (exit ${code}): ${err || out || e.message}`.slice(0, 800)));
      }
    });
    child.stdin.end(prompt);
  });
}

// Deterministic stand-in used by tests (MODEL_PROVIDER=mock).
function callMock({ prompt }) {
  const count = Number(/COUNT=(\d+)/.exec(prompt)?.[1] || 6);
  const scale = ['C4', 'D4', 'E4', 'F4', 'G4', 'A4', 'B4', 'C5'];
  const samples = Array.from({ length: count }, (_, i) => ({
    notes: Array.from({ length: 8 }, (_, j) => `${scale[(i * 3 + j * (i % 3 + 1)) % 8]}:${1 + ((i + j) % 3)}`).join(' '),
  }));
  return Promise.resolve({ samples });
}
