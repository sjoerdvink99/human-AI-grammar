/**
 * The single model-provider function. Every model step in the design
 * (model_1 generate, model_2 evaluate, model_2 extract) goes through callModel().
 * Swap the body of this function to change provider (e.g. Anthropic SDK with an API key).
 *
 * Current provider: the locally installed Claude Code CLI, run as
 *   claude -p --output-format json [--json-schema ...]
 * with the CLAUDECODE environment variable removed.
 */
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelCall {
  /** user prompt (already filled template) */
  prompt: string;
  /** system message */
  system?: string;
  /** model alias: haiku | sonnet | opus (or a full model id) */
  model?: string;
  /** when given, the model must return JSON matching this schema */
  jsonSchema?: object;
  timeoutMs?: number;
}

export interface ModelResult {
  text: string;
  /** parsed structured output when jsonSchema was given */
  json?: unknown;
  model: string;
  costUsd?: number;
  durationMs?: number;
}

const DEFAULT_SYSTEM =
  'You are a helpful assistant. Answer the user message directly. Do not mention tools, files or code environments.';

const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT_CALLS ?? 4);
let active = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (active < MAX_CONCURRENT) {
    active++;
    return;
  }
  await new Promise<void>((r) => queue.push(r));
  active++;
}
function release() {
  active--;
  const next = queue.shift();
  if (next) next();
}

export async function callModel(call: ModelCall): Promise<ModelResult> {
  await acquire();
  try {
    return await callClaudeCli(call);
  } finally {
    release();
  }
}

function callClaudeCli(call: ModelCall): Promise<ModelResult> {
  const model = call.model || 'haiku';
  const args = [
    '-p',
    '--output-format',
    'json',
    '--model',
    model,
    '--tools',
    '',
    '--no-session-persistence',
    '--system-prompt',
    call.system?.trim() ? call.system : DEFAULT_SYSTEM,
  ];
  if (call.jsonSchema) args.push('--json-schema', JSON.stringify(call.jsonSchema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    // run from a neutral directory so no project CLAUDE.md is picked up
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Model call timed out'));
    }, call.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed: any;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`claude CLI exited ${code}: ${(err || out).slice(0, 500)}`));
      }
      if (parsed.is_error) return reject(new Error(String(parsed.result ?? 'model error')));
      resolve({
        text: typeof parsed.result === 'string' ? parsed.result : JSON.stringify(parsed.result),
        json: parsed.structured_output,
        model,
        costUsd: parsed.total_cost_usd,
        durationMs: parsed.duration_ms,
      });
    });
    // prompt via stdin avoids argv length limits
    child.stdin.write(call.prompt);
    child.stdin.end();
  });
}
