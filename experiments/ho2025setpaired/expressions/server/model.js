// The single model entry point. Every [model …] step goes through callModel(), so the
// provider can be swapped by replacing this file (or setting MODEL_PROVIDER=mock for tests/offline).

import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/**
 * @param {{system: string, prompt: string, schema: object, label?: string}} req
 * @returns {Promise<object>} parsed JSON matching `schema` (shape only — callers validate semantics)
 */
export async function callModel(req) {
  if (process.env.MODEL_PROVIDER === 'mock') {
    if (!globalThis.__mockModel) throw new Error('MODEL_PROVIDER=mock but no globalThis.__mockModel set');
    return globalThis.__mockModel(req);
  }
  return callClaudeCli(req);
}

function callClaudeCli({ system, prompt, schema, label = 'model' }) {
  const args = ['-p', '--output-format', 'json', '--tools', '', '--system-prompt', system, '--json-schema', JSON.stringify(schema)];
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${label}: model call timed out`)); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(new Error(`${label}: could not start claude CLI (${e.message})`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`${label}: ${envelope.result || 'model error'}`));
        if (envelope.structured_output) return resolve(envelope.structured_output);
        resolve(extractJson(envelope.result));
      } catch (e) {
        reject(new Error(`${label}: bad CLI output (exit ${code}) ${e.message} ${err.slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

export function extractJson(text) {
  if (typeof text !== 'string') throw new Error('no text result');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf('}'), body.lastIndexOf(']')) + 1));
}
