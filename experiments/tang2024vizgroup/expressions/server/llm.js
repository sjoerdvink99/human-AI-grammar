// Single entry point for every model step. Swap providers via LLM_PROVIDER.
//   claude (default): local Claude Code CLI, `claude -p --output-format json`
//   mock:             deterministic offline responses (tests / demos without the CLI)
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROVIDER = process.env.LLM_PROVIDER || 'claude';
const MODEL = process.env.LLM_MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS || 180000);
const MAX_CONCURRENT = Number(process.env.LLM_CONCURRENCY || 3);
const workdir = mkdtempSync(join(tmpdir(), 'systemx-llm-'));

let active = 0;
const waiting = [];
async function slot() {
  if (active < MAX_CONCURRENT) { active++; return; }
  await new Promise((r) => waiting.push(r));
  active++;
}
function release() { active--; const next = waiting.shift(); if (next) next(); }

export const llmStats = { calls: 0, failures: 0, inFlight: 0, provider: PROVIDER, model: MODEL };

/**
 * Call a model.
 * @param {object} p
 * @param {string} p.role      which model role (e.g. "model_1", "model_2") — selects configuration
 * @param {string} p.system    system prompt
 * @param {string} p.prompt    user prompt
 * @param {object} p.schema    JSON schema of the expected output
 * @param {Function} [p.mock]  deterministic output for the mock provider
 * @returns {Promise<any>} parsed structured output
 */
export async function callModel({ role = 'model_1', system, prompt, schema, mock }) {
  llmStats.calls++;
  if (PROVIDER === 'mock') {
    if (!mock) throw new Error('mock provider: no mock for this call');
    return mock();
  }
  await slot();
  llmStats.inFlight++;
  try {
    return await callClaudeCli({ role, system, prompt, schema });
  } catch (e) {
    llmStats.failures++;
    throw e;
  } finally {
    llmStats.inFlight--;
    release();
  }
}

const ROLE_MODELS = {
  model_1: process.env.LLM_MODEL_1 || MODEL,
  model_2: process.env.LLM_MODEL_2 || process.env.LLM_MODEL_1 || MODEL,
};

function callClaudeCli({ role, system, prompt, schema }) {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p', // prompt is sent on stdin so text starting with '-' is never parsed as a flag
    '--output-format', 'json',
    '--model', ROLE_MODELS[role] || MODEL,
    '--tools', '',
    '--system-prompt', system,
    '--json-schema', JSON.stringify(schema),
  ];
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: workdir, stdio: ['pipe', 'pipe', 'pipe'] });
    child.stdin.end(prompt);
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`claude error: ${env.result || env.subtype}`));
        if (env.structured_output != null) return resolve(env.structured_output);
        resolve(extractJson(env.result));
      } catch (e) {
        reject(new Error(`claude CLI failed (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
    });
  });
}

export function extractJson(text) {
  const t = String(text).trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(t); } catch {}
  const s = t.search(/[[{]/);
  const e = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
  return JSON.parse(t.slice(s, e + 1));
}
