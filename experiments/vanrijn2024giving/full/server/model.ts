// The single model-provider function. Swap the implementation here to change provider.
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import type { z } from 'zod';

export interface ModelCall<T> {
  system: string;
  prompt: string;
  jsonSchema: object; // JSON Schema for structured output
  validate: z.ZodType<T>; // runtime validation of the generative output
  timeoutMs?: number;
}

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 3);
let running = 0;
const waiting: (() => void)[] = [];

async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_CONCURRENT) await new Promise<void>((r) => waiting.push(r));
  running++;
  try {
    return await fn();
  } finally {
    running--;
    waiting.shift()?.();
  }
}

function runClaude(args: string[], input: string, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('model call timed out'));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(input);
  });
}

/** Call the model once with typed input/output. Retries once on invalid output. */
export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  const args = [
    '-p',
    '--output-format', 'json',
    '--tools', '',
    '--model', process.env.CLAUDE_MODEL ?? 'sonnet',
    '--system-prompt', call.system,
    '--json-schema', JSON.stringify(call.jsonSchema),
  ];
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await slot(() => runClaude(args, call.prompt, call.timeoutMs ?? 180_000));
      const envelope = JSON.parse(raw);
      if (envelope.is_error) throw new Error(`model error: ${envelope.result ?? envelope.subtype}`);
      let data = envelope.structured_output;
      if (data === undefined) {
        const text: string = envelope.result ?? '';
        const m = text.match(/\{[\s\S]*\}/);
        data = m ? JSON.parse(m[0]) : undefined;
      }
      return call.validate.parse(data);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
