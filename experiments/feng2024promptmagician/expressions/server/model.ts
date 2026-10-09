// The single provider boundary: every model step (model_1 generate, model_2 translate)
// goes through callModel(). Swap this function to change provider.
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelCall {
  /** Which model role in the design: 'model_1' (image generator) or 'model_2' (encoder). */
  role: 'model_1' | 'model_2';
  system: string;
  prompt: string;
  model?: string;
  timeoutMs?: number;
}

const DEFAULT_MODELS: Record<ModelCall['role'], string> = {
  model_1: process.env.MODEL_1 ?? 'sonnet',
  model_2: process.env.MODEL_2 ?? 'haiku',
};

let active = 0;
const queue: (() => void)[] = [];
const MAX_CONCURRENCY = Number(process.env.MODEL_CONCURRENCY ?? 6);

async function acquire() {
  if (active < MAX_CONCURRENCY) { active++; return; }
  await new Promise<void>((r) => queue.push(r));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

/** Runs one model call and returns the text result. */
export async function callModel(call: ModelCall): Promise<string> {
  await acquire();
  try {
    return await runClaude(call);
  } finally {
    release();
  }
}

function runClaude(call: ModelCall): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', call.model ?? DEFAULT_MODELS[call.role],
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', call.system,
  ];
  return new Promise((resolve, reject) => {
    // Run from the temp dir so the CLI does not pick up this project's files.
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`model call timed out after ${call.timeoutMs ?? 180000} ms`));
    }, call.timeoutMs ?? 180000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`model error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited ${code}: ${err || out.slice(0, 400)}`));
      }
    });
    child.stdin.end(call.prompt);
  });
}

/** Extracts the first JSON value from a model reply (tolerates code fences / prose). */
export function parseJsonReply<T>(text: string): T {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model reply');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1)) as T;
}
