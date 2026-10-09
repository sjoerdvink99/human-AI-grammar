// Single provider entry point for every [model ...] step in the design.
// Swap the provider by replacing callModel(); everything else only sees text in / text out.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SYSTEM =
  'You are a creative-writing language model embedded in a story editor. ' +
  'Follow the task pattern in the prompt exactly. Output only what is asked for, no commentary, no markdown fences.';

// Empty scratch dir so the CLI does not pick up project files/CLAUDE.md as context.
const SCRATCH = mkdtempSync(join(tmpdir(), 'systemx-'));

/**
 * @param {string} prompt full prompt text built by a compose function
 * @param {{timeoutMs?: number}} [opts]
 * @returns {Promise<string>} the model's raw text response
 */
export function callModel(prompt, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 120000;
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--system-prompt', SYSTEM,
    '--tools', '',
    '--no-session-persistence',
  ];
  if (process.env.MODEL) args.push('--model', process.env.MODEL);

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: SCRATCH });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Model call timed out'));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(parsed.result || 'Model error'));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}
