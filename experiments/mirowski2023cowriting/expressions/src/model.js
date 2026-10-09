// The single model-provider function. Every [model ...] step in the design goes through callModel().
// To swap providers (e.g. the Anthropic API), replace the body of callModel and keep its signature.
import { spawn } from 'node:child_process';
import os from 'node:os';

const MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY || 4);

let running = 0;
const queue = [];
function acquire() {
  return new Promise((resolve) => {
    if (running < MAX_CONCURRENT) { running++; resolve(); } else queue.push(resolve);
  });
}
function release() {
  const next = queue.shift();
  if (next) next(); else running--;
}

/**
 * @param {object} args
 * @param {string} args.system  system prompt for this model role
 * @param {string} args.prompt  user prompt
 * @returns {Promise<string>}   the model's text reply
 */
export async function callModel({ system, prompt }) {
  await acquire();
  try {
    return await runClaude({ system, prompt });
  } finally {
    release();
  }
}

function runClaude({ system, prompt }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--tools', '', '--model', MODEL];
    if (system) args.push('--system-prompt', system);
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, {
      env,
      cwd: os.tmpdir(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS / 1000}s`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`claude CLI error: ${String(parsed.result || parsed.subtype || 'unknown').slice(0, 500)}`));
      }
      resolve(parsed.result);
    });
    child.stdin.end(prompt);
  });
}
