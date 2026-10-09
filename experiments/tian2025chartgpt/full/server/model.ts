// The single provider boundary for every model step (model_1 and model_2).
// Implementation: the locally installed Claude Code CLI, `claude -p --output-format json`,
// started with CLAUDECODE removed from the environment. Swap the provider by replacing callModel().
import { spawn } from 'node:child_process';
import os from 'node:os';

export type ModelRole = 'model_1' | 'model_2';

export interface ModelRequest {
  role: ModelRole;
  system: string;
  prompt: string;
}

const MODEL_FOR: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? 'haiku', // stepwise chart model (many sequential calls → fast model)
  model_2: process.env.MODEL_2 ?? 'sonnet', // utterance abstraction model (offline dataset construction)
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 120_000);
const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 6);
let running = 0;
const queue: (() => void)[] = [];

async function acquire() {
  if (running < MAX_CONCURRENT) {
    running++;
    return;
  }
  await new Promise<void>((resolve) => queue.push(resolve));
  running++;
}
function release() {
  running--;
  queue.shift()?.();
}

export async function callModel(req: ModelRequest): Promise<string> {
  await acquire();
  try {
    return await runClaude(req);
  } finally {
    release();
  }
}

function runClaude({ role, system, prompt }: ModelRequest): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL_FOR[role],
    '--system-prompt', system,
    '--tools', '',
    '--no-session-persistence',
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${role} timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`could not start claude CLI: ${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`${role} error: ${parsed.result ?? parsed.subtype}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`${role} returned unparseable output (exit ${code}): ${(err || out).slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON value from model text (tolerates code fences and surrounding prose). */
export function extractJSON(text: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const body = fenced ? fenced[1] : text;
  try {
    return JSON.parse(body.trim());
  } catch {
    const start = body.search(/[[{]/);
    if (start < 0) throw new Error('no JSON in model output');
    const open = body[start];
    const close = open === '{' ? '}' : ']';
    const end = body.lastIndexOf(close);
    return JSON.parse(body.slice(start, end + 1));
  }
}

export async function callModelJSON(req: ModelRequest, retries = 1): Promise<unknown> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return extractJSON(await callModel(req));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}
