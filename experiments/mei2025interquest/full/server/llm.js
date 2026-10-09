// Single entry point for every model step (model_1 and model_2).
// Swap the provider by replacing `runProvider` — everything else calls `callModel`.
import { spawn } from 'node:child_process';
import Ajv from 'ajv';

const ajv = new Ajv({ allErrors: true, strict: false });

// Distinct model roles from the design. Each has its own system prompt / configuration.
export const MODEL_ROLES = {
  // model_1 = language model
  model_1: {
    model: process.env.MODEL_1 || process.env.MODEL || 'sonnet',
    system:
      'You are the reasoning component of a personalized conversational search agent. ' +
      'You infer users\' implicit information interests and maintain their cross-task preferences. ' +
      'Answer only with JSON that matches the provided schema. Never invent user preferences that are not supported by the input.',
  },
  // model_2 = embedding / similarity model. No embedding API is available, so the
  // same CLI is configured as a pure similarity scorer (no reasoning text, scores only).
  model_2: {
    model: process.env.MODEL_2 || process.env.MODEL || 'haiku',
    system:
      'You are a semantic similarity model. You behave like a sentence-embedding model: given a query text and candidate texts, ' +
      'return a cosine-like similarity in [0,1] for each candidate based only on meaning. Output JSON only.',
  },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 180000);

/** Provider: Claude Code CLI, started with CLAUDECODE removed from the environment. */
function runProvider({ prompt, system, model, schema }) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p', prompt,
      '--output-format', 'json',
      '--model', model,
      '--tools', '',
      '--system-prompt', system,
      '--json-schema', JSON.stringify(schema),
    ];
    const child = spawn(process.env.CLAUDE_BIN || 'claude', args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`model error: ${envelope.result}`));
        if (envelope.structured_output !== undefined && envelope.structured_output !== null) return resolve(envelope.structured_output);
        resolve(parseJsonLoose(envelope.result));
      } catch (e) {
        reject(new Error(`could not parse model output: ${e.message}`));
      }
    });
  });
}

function parseJsonLoose(text) {
  if (typeof text !== 'string') return text;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  return JSON.parse(start >= 0 ? body.slice(start) : body);
}

/**
 * Call a model role with a typed input (prompt) and a typed output (JSON schema).
 * Output is validated against the schema and then by an optional `validate` hook that
 * enforces representation constraints; one retry on failure.
 */
export async function callModel({ role = 'model_1', task, prompt, schema, validate }) {
  const cfg = MODEL_ROLES[role];
  if (!cfg) throw new Error(`unknown model role ${role}`);
  const check = ajv.compile(schema);
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    const started = Date.now();
    try {
      const fullPrompt = attempt === 0 ? prompt : `${prompt}\n\nYour previous answer was invalid (${lastErr.message}). Follow the schema exactly.`;
      const output = await runProvider({ prompt: fullPrompt, system: cfg.system, model: cfg.model, schema });
      if (!check(output)) throw new Error(ajv.errorsText(check.errors));
      const result = validate ? validate(output) : output;
      log(role, task, Date.now() - started, 'ok');
      return result;
    } catch (e) {
      lastErr = e;
      log(role, task, Date.now() - started, `fail: ${e.message.slice(0, 200)}`);
    }
  }
  throw lastErr;
}

function log(role, task, ms, status) {
  console.log(`[${role}] ${task || ''} ${ms}ms ${status}`);
}
