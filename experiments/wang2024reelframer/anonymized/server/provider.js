// The single model-provider function. Every model step (model_1, model_2, model_3)
// goes through callModel(). To swap providers, replace the body of this function.
import { spawn } from 'node:child_process';
import os from 'node:os';

/** Model roles from the design, each with its own configuration. */
export const MODELS = {
  model_1: { model: process.env.MODEL_1 || 'sonnet', timeoutMs: 240_000 }, // text LLM: extract / generate
  model_2: { model: process.env.MODEL_2 || 'haiku', timeoutMs: 120_000 },  // matcher
  model_3: { model: process.env.MODEL_3 || 'sonnet', timeoutMs: 300_000 }, // image generator (SVG)
};

/**
 * Run one model call.
 * @param {'model_1'|'model_2'|'model_3'} role
 * @param {{system: string, prompt: string}} input
 * @returns {Promise<string>} the model's text output
 */
export function callModel(role, { system, prompt }) {
  const cfg = MODELS[role];
  if (!cfg) throw new Error(`Unknown model role ${role}`);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', cfg.model,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', system,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${role} timed out after ${cfg.timeoutMs / 1000}s`));
    }, cfg.timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed;
      try { parsed = JSON.parse(out); } catch {
        return reject(new Error(`${role}: CLI exited ${code} without JSON output. ${err.slice(0, 500)}`));
      }
      if (parsed.is_error || typeof parsed.result !== 'string') {
        return reject(new Error(`${role}: ${parsed.result || parsed.subtype || 'model error'}`));
      }
      resolve(parsed.result);
    });
    child.stdin.end(prompt);
  });
}
