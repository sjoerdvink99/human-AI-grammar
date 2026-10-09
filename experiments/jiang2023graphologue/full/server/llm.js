// The single model-provider function. Swap the body of callModel to change provider.
import { spawn } from 'node:child_process';
import os from 'node:os';

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY || 4);
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 240000);
let running = 0;
/** @type {(() => void)[]} */ const queue = [];

async function acquire() {
  if (running < MAX_CONCURRENT) { running++; return; }
  await new Promise((resolve) => queue.push(() => resolve(undefined)));
  running++;
}
function release() { running--; const next = queue.shift(); if (next) next(); }

/**
 * Call the language model.
 * @param {{system:string, user:string}} prompt
 * @returns {Promise<string>} the model's text output
 */
export async function callModel(prompt) {
  if (process.env.MOCK_MODEL) return (await import('./mockModel.js')).mockModel(prompt);
  await acquire();
  try {
    return await callClaudeCli(prompt);
  } finally { release(); }
}

/** @param {{system:string, user:string}} prompt */
function callClaudeCli(prompt) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence', '--system-prompt', prompt.system];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const data = JSON.parse(out);
        if (data.is_error || typeof data.result !== 'string') reject(new Error(`Model error: ${data.result || data.subtype || 'unknown'}`));
        else resolve(data.result.trim());
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt.user);
  });
}
