// The single model entry point. Every model step (model_1 = LLM, model_2 = embedding model) goes through
// callModel(). Swap the provider with MODEL_PROVIDER (claude-cli | mock).
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mockModel } from './mockModel.js';

// Distinct model roles with separate configurations.
export const MODEL_ROLES = {
  model_1: {
    description: 'large language model',
    model: process.env.CLAUDE_MODEL || 'haiku',
    system:
      'You are the analysis component of a classroom monitoring tool for programming instructors. ' +
      'You analyze student code test results and group chat messages. Be concise, factual and grounded only in the data given. ' +
      'Always answer with JSON that matches the requested schema.',
  },
  model_2: {
    description: 'embedding model',
    model: process.env.CLAUDE_EMBED_MODEL || process.env.CLAUDE_MODEL || 'haiku',
    system:
      'You are an embedding model. You map each text to a fixed-length numeric vector by scoring it on the named semantic ' +
      'dimensions you are given (0 = absent, 1 = dominant). Output only numbers in the requested JSON schema.',
  },
};

const jobs = []; // recent model jobs for the status strip
let jobSeq = 0;
const listeners = new Set();
export const onModelJob = (fn) => listeners.add(fn);
export const recentModelJobs = () => jobs.slice(-25);

const cwd = mkdtempSync(join(tmpdir(), 'systemx-claude-'));

function runClaudeCli({ role, prompt, schema, timeoutMs = 180000 }) {
  const cfg = MODEL_ROLES[role];
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--model', cfg.model,
    '--system-prompt', cfg.system,
    '--tools', '',
    '--no-session-persistence',
  ];
  if (schema) args.push('--json-schema', JSON.stringify(schema));
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('claude CLI timed out')); }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      let env;
      try { env = JSON.parse(out); } catch { return reject(new Error(`claude CLI exit ${code}: ${(err || out).slice(0, 400)}`)); }
      if (env.is_error) return reject(new Error(`claude CLI error: ${String(env.result || env.subtype).slice(0, 400)}`));
      if (env.structured_output !== undefined && env.structured_output !== null) return resolve(env.structured_output);
      resolve(extractJson(env.result));
    });
  });
}

export function extractJson(text) {
  if (typeof text !== 'string') return text;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('model returned no JSON');
  const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
  return JSON.parse(body.slice(start, end + 1));
}

// Simple concurrency limiter so a burst of steps does not spawn too many CLI processes.
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY || 3);
let running = 0;
const waiting = [];
async function slot() {
  if (running < MAX_CONCURRENT) { running++; return; }
  await new Promise((r) => waiting.push(r));
  running++;
}
function release() { running--; const next = waiting.shift(); if (next) next(); }

/**
 * callModel — the one swappable provider function.
 * @param {object} p
 * @param {'model_1'|'model_2'} p.role
 * @param {string} p.step   label of the grammar step, e.g. 'P1 model_1 assign'
 * @param {string} p.task   key used by the mock provider
 * @param {string} p.prompt
 * @param {object} p.schema JSON schema of the expected output
 * @param {object} [p.input] structured input (mock provider only)
 * @param {(out:any)=>any} [p.validate] throws if the output is invalid; returns the cleaned output
 */
export async function callModel({ role, step, task, prompt, schema, input, validate, retries = 1 }) {
  const job = { id: ++jobSeq, step, role, status: 'queued', started: Date.now(), ended: null, error: null };
  jobs.push(job); if (jobs.length > 100) jobs.shift();
  const emit = () => listeners.forEach((fn) => fn(job));
  emit();
  await slot();
  job.status = 'running'; job.started = Date.now(); emit();
  try {
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const provider = process.env.MODEL_PROVIDER || 'claude-cli';
        const raw = provider === 'mock' ? await mockModel(task, input) : await runClaudeCli({ role, prompt, schema });
        const out = validate ? validate(raw) : raw;
        job.status = 'done'; job.ended = Date.now(); emit();
        return out;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr;
  } catch (e) {
    job.status = 'error'; job.error = String(e.message || e); job.ended = Date.now(); emit();
    throw e;
  } finally {
    release();
  }
}
