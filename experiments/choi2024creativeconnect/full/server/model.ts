// The single model-provider boundary. Every model step (model_1 … model_6) goes through
// callModel(). To swap providers, reimplement this function; callers do not change.
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ROLES, type ModelRole } from './roles.ts';

export interface ModelCall {
  role: ModelRole;
  prompt: string;
  /** JSON schema for structured output. */
  schema: object;
  /** Absolute paths of images the model must look at (vision roles only). */
  images?: string[];
}

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 240_000);
let active = 0;
const queue: (() => void)[] = [];

async function acquire() {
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

const workDir = path.join(tmpdir(), 'system-x-model-cwd');
mkdirSync(workDir, { recursive: true });

function runClaude(call: ModelCall): Promise<unknown> {
  const role = ROLES[call.role];
  const model = process.env[`MODEL_${call.role.split('_')[1]}`] ?? process.env.MODEL_DEFAULT ?? role.defaultModel;
  const args = [
    '-p',
    call.images?.length
      ? `${call.prompt}\n\nUse the Read tool to look at these image files, in this order:\n${call.images.map((p) => `- ${p}`).join('\n')}`
      : call.prompt,
    '--output-format',
    'json',
    '--json-schema',
    JSON.stringify(call.schema),
    '--append-system-prompt',
    role.system,
    '--no-session-persistence',
    '--model',
    model,
  ];
  if (call.images?.length) {
    const dirs = [...new Set(call.images.map((p) => path.dirname(p)))];
    args.push('--allowedTools', 'Read', '--add-dir', ...dirs);
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { cwd: workDir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${call.role} timed out`));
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
        if (parsed.is_error) return reject(new Error(`${call.role}: ${parsed.result ?? 'model error'}`));
        if (parsed.structured_output !== undefined) return resolve(parsed.structured_output);
        // Fallback: parse JSON from the text result.
        const text: string = parsed.result ?? '';
        const m = text.match(/\{[\s\S]*\}/);
        if (m) return resolve(JSON.parse(m[0]));
        reject(new Error(`${call.role}: no structured output`));
      } catch {
        reject(new Error(`${call.role}: claude exited ${code}: ${err.slice(0, 500) || out.slice(0, 500)}`));
      }
    });
  });
}

/**
 * Call a model role and validate its output. `validate` throws on invalid output;
 * the call is retried once before the error propagates.
 */
export async function callModel<T>(call: ModelCall, validate: (raw: any) => T | Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    await acquire();
    try {
      const raw = await runClaude(call);
      return await validate(raw);
    } catch (e) {
      lastError = e;
      console.warn(`[${call.role}] attempt ${attempt + 1} failed:`, (e as Error).message);
    } finally {
      release();
    }
  }
  throw lastError;
}
