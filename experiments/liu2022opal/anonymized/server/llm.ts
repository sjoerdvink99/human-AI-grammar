// The one place where model calls happen. Swap the provider by replacing `callModel`.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Grammar actors: model_1 = text brainstormer, model_2 = embedder/scorer, model_3 = image (SVG) generator. */
export type ModelRole = 'model_1' | 'model_2' | 'model_3';

const ROLE_CONFIG: Record<ModelRole, { model: string; system: string }> = {
  model_1: {
    model: process.env.MODEL_1 ?? 'sonnet',
    system:
      'You are a creative director helping a designer brainstorm visual ideas. Answer only with the requested JSON.',
  },
  model_2: {
    model: process.env.MODEL_2 ?? 'haiku',
    system:
      'You are a deterministic scoring function that maps text to numeric style vectors. Be consistent: the same text must always receive the same scores. Answer only with the requested JSON.',
  },
  model_3: {
    model: process.env.MODEL_3 ?? 'sonnet',
    system:
      'You are an illustrator who draws by writing SVG code. Answer only with the requested JSON.',
  },
};

const MAX_PARALLEL = Number(process.env.MAX_PARALLEL ?? 3);
let running = 0;
const queue: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_PARALLEL) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    queue.shift()?.();
  }
}

// Run the CLI in an empty directory so it never picks up project files or settings.
const SCRATCH = mkdtempSync(join(tmpdir(), 'system-x-'));

/**
 * Call a model with a prompt and a JSON schema; returns the parsed structured output.
 * Throws on CLI failure or when the output does not satisfy the schema's top-level shape.
 */
export function callModel<T>(role: ModelRole, prompt: string, schema: object, timeoutMs = 180_000): Promise<T> {
  const cfg = ROLE_CONFIG[role];
  return slot(
    () =>
      new Promise<T>((resolve, reject) => {
        const env = { ...process.env };
        delete env.CLAUDECODE;
        const args = [
          '-p',
          prompt,
          '--output-format',
          'json',
          '--model',
          cfg.model,
          '--system-prompt',
          cfg.system,
          '--tools',
          '',
          '--no-session-persistence',
          '--json-schema',
          JSON.stringify(schema),
        ];
        const child = spawn('claude', args, { cwd: SCRATCH, env, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        let err = '';
        child.stdout.on('data', (d) => (out += d));
        child.stderr.on('data', (d) => (err += d));
        const timer = setTimeout(() => {
          child.kill('SIGTERM');
          reject(new Error(`${role} timed out after ${timeoutMs / 1000}s`));
        }, timeoutMs);
        child.on('error', (e) => {
          clearTimeout(timer);
          reject(e);
        });
        child.on('close', (code) => {
          clearTimeout(timer);
          try {
            const env = JSON.parse(out);
            if (env.is_error) return reject(new Error(`${role} error: ${env.result ?? env.subtype}`));
            const data = env.structured_output ?? JSON.parse(env.result);
            resolve(data as T);
          } catch {
            reject(new Error(`${role} failed (exit ${code}): ${(err || out).slice(0, 400)}`));
          }
        });
      }),
  );
}
