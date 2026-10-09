import { spawn } from 'node:child_process';
import type { ComposedPrompt } from '../shared/types';

/**
 * The single provider boundary for every language-model step (model_1, model_2, model_4).
 * Swap the body of `callModel` to change provider; callers only depend on this signature.
 *
 * Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
 * started with the CLAUDECODE environment variable removed.
 */
export interface ModelCall {
  model: string;
  prompt: ComposedPrompt;
  /** JSON schema for structured output. When omitted the plain text result is returned. */
  schema?: object;
  timeoutMs?: number;
}

export interface ModelResult<T> {
  value: T;
  costUsd?: number;
}

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
let active = 0;
const queue: (() => void)[] = [];

async function acquire(): Promise<void> {
  if (active < MAX_CONCURRENT) {
    active++;
    return;
  }
  await new Promise<void>((resolve) => queue.push(resolve));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

export async function callModel<T = string>(call: ModelCall): Promise<ModelResult<T>> {
  await acquire();
  try {
    return await callClaudeCli<T>(call);
  } finally {
    release();
  }
}

function callClaudeCli<T>({ model, prompt, schema, timeoutMs = 180_000 }: ModelCall): Promise<ModelResult<T>> {
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', model,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', prompt.system,
  ];
  if (schema) args.push('--json-schema', JSON.stringify(schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed: any;
      try {
        parsed = JSON.parse(stdout);
      } catch {
        return reject(new Error(`claude exited ${code}: ${stderr || stdout}`.slice(0, 500)));
      }
      if (parsed.is_error) return reject(new Error(`Model error: ${String(parsed.result ?? parsed.subtype).slice(0, 500)}`));
      let value: unknown = parsed.result;
      if (schema) {
        value = parsed.structured_output;
        if (value === undefined) {
          try {
            value = JSON.parse(extractJson(String(parsed.result)));
          } catch {
            return reject(new Error('Model did not return valid JSON'));
          }
        }
      }
      resolve({ value: value as T, costUsd: parsed.total_cost_usd });
    });
    child.stdin.write(prompt.user);
    child.stdin.end();
  });
}

function extractJson(text: string): string {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) return fenced[1];
  const start = text.search(/[[{]/);
  return start >= 0 ? text.slice(start) : text;
}

/** Retry a validated model step: generative output is re-requested when validation fails. */
export async function withRetries<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr;
}
