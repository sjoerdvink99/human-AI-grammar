// The single swap point for the model provider. Every model step in the app goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment.
import { spawn } from 'node:child_process';
import os from 'node:os';

export type ModelRole = 'model_1' | 'model_2';

/** Configuration per model role in the design: distinct roles get distinct models / system prompts. */
const ROLE_CONFIG: Record<ModelRole, { model: string; system: string }> = {
  // model_1: embedding role — turns text into numeric vectors over concept axes.
  model_1: {
    model: process.env.MODEL_1 ?? 'haiku',
    system:
      'You are an embedding function. You read texts and output only numeric scores as strict JSON. ' +
      'Never output prose, markdown fences, or explanations.',
  },
  // model_2: reading role — extracts short answers from documents and embeds answers on facets.
  model_2: {
    model: process.env.MODEL_2 ?? 'sonnet',
    system:
      'You are a careful reading assistant used inside a data-analysis tool. ' +
      'You answer strictly from the given texts and output only strict JSON, no prose or markdown fences.',
  },
};

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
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
  queue.shift()?.();
}

function runCli(model: string, system: string, prompt: string, timeoutMs: number): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn(
      'claude',
      ['-p', '--output-format', 'json', '--model', model, '--tools', '', '--system-prompt', system],
      { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] },
    );
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`model call timed out after ${timeoutMs} ms`));
    }, timeoutMs);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`claude exited ${code}: ${err || out}`.slice(0, 800)));
      try {
        const envelope = JSON.parse(out);
        if (envelope.is_error) return reject(new Error(`claude error: ${envelope.result}`));
        resolve(String(envelope.result ?? ''));
      } catch {
        reject(new Error(`could not parse CLI output: ${out.slice(0, 400)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Pull the first JSON object/array out of a model reply (tolerates fences and stray prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('model reply contained no JSON');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Call a model role with a prompt and return parsed JSON.
 * `validate` throws if the output does not satisfy the expected schema; one retry is made on failure.
 */
export async function callModel<T>(
  role: ModelRole,
  prompt: string,
  validate: (v: unknown) => T,
  opts: { timeoutMs?: number; retries?: number } = {},
): Promise<T> {
  const { model, system } = ROLE_CONFIG[role];
  const retries = opts.retries ?? 1;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await acquire();
    try {
      const reply = await runCli(model, system, prompt, opts.timeoutMs ?? 240_000);
      return validate(extractJson(reply));
    } catch (e) {
      lastErr = e;
      console.warn(`[${role}] attempt ${attempt + 1} failed:`, (e as Error).message);
    } finally {
      release();
    }
  }
  throw lastErr;
}
