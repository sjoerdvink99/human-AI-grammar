// The single model-provider boundary. Every [model …] step goes through callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment.
// Swap with MODEL_PROVIDER=template (no model; callers fall back to template text).

import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROVIDER = process.env.MODEL_PROVIDER || 'claude';
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || 'haiku';
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 90000);
const SCRATCH = mkdtempSync(join(tmpdir(), 'systemx-model-'));

export const providerName = () => (PROVIDER === 'claude' ? `claude-cli:${CLAUDE_MODEL}` : PROVIDER);

/**
 * @param {{system: string, prompt: string}} req
 * @returns {Promise<string>} raw text answer of the model
 */
export async function callModel({ system, prompt }) {
  if (PROVIDER === 'template') throw new Error('model provider disabled (MODEL_PROVIDER=template)');
  if (PROVIDER !== 'claude') throw new Error(`unknown MODEL_PROVIDER ${PROVIDER}`);
  return callClaudeCli({ system, prompt });
}

function callClaudeCli({ system, prompt }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', CLAUDE_MODEL,
    '--system-prompt', system,
    '--tools', '',
    '--no-session-persistence',
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, cwd: SCRATCH, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('model call timed out'));
    }, TIMEOUT_MS);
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
        if (parsed.is_error) return reject(new Error(String(parsed.result || 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from a model answer (tolerates code fences / prose). */
export function parseJsonAnswer(text) {
  const cleaned = text.replace(/```(?:json)?/g, '');
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in model answer');
  return JSON.parse(cleaned.slice(start, end + 1));
}
