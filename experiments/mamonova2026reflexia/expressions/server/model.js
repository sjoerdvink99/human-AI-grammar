// The single provider function. Every model step goes through callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap this file to change provider.

import { spawn } from 'node:child_process';
import os from 'node:os';

// Distinct model roles from the design. Each can be pointed at a different model via env.
export const MODEL_ROLES = {
  model_1: { model: process.env.MODEL_1 || '' }, // language model: summary, expand, follow-ups, session summary, chat
  model_2: { model: process.env.MODEL_2 || '' }, // image model: here a model asked to draw SVG
};

/**
 * @param {{role: 'model_1'|'model_2', system: string, prompt: string, timeoutMs?: number}} args
 * @returns {Promise<string>} the model's text output
 */
export function callModel({ role, system, prompt, timeoutMs = Number(process.env.MODEL_TIMEOUT_MS || 360000) }) {
  const cfg = MODEL_ROLES[role];
  if (!cfg) throw new Error(`unknown model role ${role}`);
  const args = ['-p', '--output-format', 'json', '--tools', '', '--no-session-persistence', '--system-prompt', system];
  if (cfg.model) args.push('--model', cfg.model);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('model call timed out'));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`could not start claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`claude CLI returned non-JSON output (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`model error: ${String(parsed.result || parsed.subtype || 'unknown').slice(0, 400)}`));
      }
      resolve(parsed.result);
    });
    child.stdin.end(prompt);
  });
}
