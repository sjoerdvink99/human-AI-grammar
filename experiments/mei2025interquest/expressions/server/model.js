// @ts-check
// The single entry point for every [model …] step in the design.
// Swap providers by setting MODEL_PROVIDER (claude-cli | mock) or adding a branch here.
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

/**
 * Model roles in the design. model_1 reasons / generates, model_2 matches tasks.
 * @type {Record<string, {model: string, system: string}>}
 */
export const MODEL_ROLES = {
  model_1: {
    model: process.env.MODEL_1 || 'sonnet',
    system:
      'You are the reasoning component of a personalised web-search assistant that keeps a memory of its user. ' +
      'You answer only with data matching the requested JSON schema. Be concrete and concise. Never invent facts about the user that are not supported by the input.',
  },
  model_2: {
    model: process.env.MODEL_2 || 'haiku',
    system:
      'You are a matching component. Given a target task and a list of past tasks, you judge semantic similarity. ' +
      'You answer only with data matching the requested JSON schema.',
  },
};

const CWD = mkdtempSync(join(tmpdir(), 'system-x-model-'));

/** @type {((role: string, op: string, input: any) => any) | null} */
let mockHandler = null;
/** Install a mock handler (used by tests and MODEL_PROVIDER=mock). */
export function setMockHandler(/** @type {any} */ fn) { mockHandler = fn; }

/**
 * Call a model with typed input and validated output.
 * @template {z.ZodType} S
 * @param {{role: 'model_1'|'model_2', op: string, prompt: string, schema: S, input?: any}} args
 * @returns {Promise<z.infer<S>>}
 */
export async function callModel({ role, op, prompt, schema, input }) {
  const provider = process.env.MODEL_PROVIDER || 'claude-cli';
  let raw;
  if (provider === 'mock') {
    if (!mockHandler) throw new Error('No mock handler installed');
    raw = await mockHandler(role, op, input);
  } else {
    const { $schema, ...jsonSchema } = /** @type {any} */ (z.toJSONSchema(schema, { io: 'input' }));
    raw = await callClaudeCli(role, prompt, jsonSchema);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`${role} ${op}: output failed validation: ${parsed.error.message}`);
  }
  return parsed.data;
}

/**
 * @param {string} role
 * @param {string} prompt
 * @param {object} jsonSchema
 */
function callClaudeCli(role, prompt, jsonSchema) {
  const cfg = MODEL_ROLES[role];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p', prompt,
    '--output-format', 'json',
    '--model', cfg.model,
    '--system-prompt', cfg.system,
    '--json-schema', JSON.stringify(jsonSchema),
    '--tools', '',
    '--no-session-persistence',
    '--strict-mcp-config',
    '--setting-sources', '',
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, cwd: CWD, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${role}: claude CLI timed out`)); }, 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out);
        if (j.is_error) return reject(new Error(`${role}: ${j.result || j.subtype}`));
        if (j.structured_output) return resolve(j.structured_output);
        resolve(extractJson(j.result));
      } catch (e) {
        reject(new Error(`${role}: claude CLI exited ${code}: ${err || out}`.slice(0, 800)));
      }
    });
  });
}

/** Pull the first JSON object out of free text (fallback when structured output is missing). */
export function extractJson(/** @type {string} */ text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model output');
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf('}'), body.lastIndexOf(']')) + 1));
}
