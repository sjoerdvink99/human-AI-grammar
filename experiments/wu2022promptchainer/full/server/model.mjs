// The single model-provider function. Swap the body of callModel() to change provider.
import { spawn } from 'node:child_process';

const MODEL = process.env.MODEL || 'haiku';
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY || 4);
let active = 0;
const waiting = [];

async function acquire() {
  if (active < MAX_CONCURRENT) { active++; return; }
  await new Promise((r) => waiting.push(r));
  active++;
}
function release() {
  active--;
  const next = waiting.shift();
  if (next) next();
}

/**
 * callModel({ role, system, prompt }) -> Promise<string>
 * role: 'model_1' (language model) | 'model_2' (toxicity classifier); used for logging/config.
 */
export async function callModel({ role = 'model_1', system, prompt }) {
  await acquire();
  try {
    return await runClaude({ system, prompt, role });
  } finally {
    release();
  }
}

function runClaude({ system, prompt, role }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence', '--model', MODEL];
  if (system) args.push('--system-prompt', system);
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${role}: model call timed out`)); }, 120000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${role}: ${parsed.result || 'model error'}`));
        resolve(String(parsed.result ?? '').trim());
      } catch {
        reject(new Error(`${role}: claude exited ${code}: ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
