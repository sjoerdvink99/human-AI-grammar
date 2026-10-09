// The single model-provider boundary. Every [model …] step goes through callModel().
// Implementation: local Claude Code CLI (`claude -p --output-format json`), with CLAUDECODE unset.
// Swap the provider by replacing `runProvider`.
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import type { z } from 'zod';

const MODEL = process.env.CLAUDE_MODEL ?? 'haiku';
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 120_000);

// --- tiny semaphore so a 4-branch map doesn't spawn a dozen CLIs at once ---
let active = 0;
const waiting: (() => void)[] = [];
async function acquire() {
  if (active < MAX_CONCURRENT) {
    active++;
    return;
  }
  await new Promise<void>((r) => waiting.push(r));
  active++;
}
function release() {
  active--;
  waiting.shift()?.();
}

function runProvider(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--model', MODEL];
    const child = spawn('claude', args, { env, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS} ms`));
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
        const parsed = JSON.parse(out) as { result?: string; is_error?: boolean };
        if (parsed.is_error || typeof parsed.result !== 'string') {
          reject(new Error(`Model error: ${parsed.result ?? err ?? 'no result'}`));
        } else resolve(parsed.result);
      } catch {
        reject(new Error(`claude exited ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON object out of a model reply (tolerates code fences and stray prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object in model output');
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Call the model with a prompt and validate its JSON reply against `schema`.
 * Retries once when the output is not valid (generative output is validated before use).
 */
export async function callModel<T>(prompt: string, schema: z.ZodType<T>, attempts = 2): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    await acquire();
    try {
      const raw = await runProvider(prompt);
      const result = schema.safeParse(extractJson(raw));
      if (result.success) return result.data;
      lastError = new Error(`Invalid model output: ${result.error.issues[0]?.message}`);
    } catch (e) {
      lastError = e;
    } finally {
      release();
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}
