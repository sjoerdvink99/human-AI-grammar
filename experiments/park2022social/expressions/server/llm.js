// The single swap point for the model provider.
// callModel({ system, prompt, schema }) -> parsed JSON object matching `schema`.
// Implementation: the locally installed Claude Code CLI in print mode.
import { spawn } from 'node:child_process';
import os from 'node:os';

const MODEL = process.env.SIM_MODEL || 'haiku';
const MAX_CONCURRENT = Number(process.env.SIM_CONCURRENCY || 4);
const TIMEOUT_MS = Number(process.env.SIM_TIMEOUT_MS || 180000);

let active = 0;
const waiting = [];
async function acquire() {
  if (active < MAX_CONCURRENT) { active++; return; }
  await new Promise((resolve) => waiting.push(resolve));
  active++;
}
function release() {
  active--;
  const next = waiting.shift();
  if (next) next();
}

function runClaude({ system, prompt, schema }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p', '--output-format', 'json', '--model', MODEL,
      '--tools', '', '--no-session-persistence', '--setting-sources', '',
      '--system-prompt', system,
    ];
    if (schema) args.push('--json-schema', JSON.stringify(schema));
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`model error: ${envelope.result}`));
        if (envelope.structured_output !== undefined) return resolve(envelope.structured_output);
        resolve(extractJson(envelope.result));
      } catch (e) {
        reject(new Error(`could not parse model output: ${e.message}`));
      }
    });
    child.stdin.end(prompt);
  });
}

export function extractJson(text) {
  const s = String(text).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(s); } catch { /* fall through */ }
  const start = s.search(/[[{]/);
  const end = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
  if (start >= 0 && end > start) return JSON.parse(s.slice(start, end + 1));
  throw new Error('no JSON in model output');
}

/**
 * Call the model and validate the result. `validate(output)` must return the cleaned
 * value or throw; on failure the call is retried once.
 */
export async function callModel({ system, prompt, schema, validate = (x) => x, retries = 1 }) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await acquire();
    try {
      const raw = await runClaude({ system, prompt, schema });
      return validate(raw);
    } catch (e) {
      lastError = e;
    } finally {
      release();
    }
  }
  throw lastError;
}

export const modelInfo = { provider: 'claude-code-cli', model: MODEL };
