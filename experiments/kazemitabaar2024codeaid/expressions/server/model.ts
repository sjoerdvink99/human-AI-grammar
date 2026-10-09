// The single provider boundary. Every model step in the design goes through callModel().
// Swap the implementation of `runProvider` to change provider (e.g. Anthropic API).
import { spawn } from 'node:child_process';
import { z } from 'zod';

/** model_1 drives the v1 processes, model_2 the v2 processes. */
export type ModelRole = 'model_1' | 'model_2';

const ROLE_CONFIG: Record<ModelRole, { model: string; persona: string }> = {
  model_1: {
    model: process.env.MODEL_1 ?? 'sonnet',
    persona:
      'You are the first-generation teaching assistant of an introductory C programming course. ' +
      'You help students learn; you never hand out complete solutions to assignments.',
  },
  model_2: {
    model: process.env.MODEL_2 ?? 'sonnet',
    persona:
      'You are the teaching assistant of an introductory C programming course (second generation). ' +
      'You help students learn C concepts. Code you write is used internally by the system and is never ' +
      'shown verbatim to students, so it must be correct, idiomatic C.',
  },
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);

async function runProvider(model: string, system: string, prompt: string): Promise<string> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', model,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', system,
  ];
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error('Model call timed out'));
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
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude exited with ${code}: ${(err || out).slice(0, 500)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object from model text (tolerates ``` fences and surrounding prose). */
export function parseJsonLoose(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('No JSON object in model output');
  return JSON.parse(candidate.slice(start, end + 1));
}

interface CallOptions<T> {
  role: ModelRole;
  task: string; // operation-specific system instructions
  prompt: string; // composed prompt built from the preceding state only
  schema?: z.ZodType<T>; // when given, output must be JSON matching it
}

/** Call a model. With a schema, returns validated JSON (one retry on invalid output); otherwise text. */
export async function callModel<T = string>(opts: CallOptions<T>): Promise<T> {
  const cfg = ROLE_CONFIG[opts.role];
  const system =
    cfg.persona + '\n\n' + opts.task +
    (opts.schema ? '\n\nRespond with a single JSON object only — no prose, no markdown fences.' : '');
  if (!opts.schema) return (await runProvider(cfg.model, system, opts.prompt)) as T;

  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt === 0
      ? opts.prompt
      : `${opts.prompt}\n\nYour previous reply was invalid (${lastError}). Reply again with valid JSON only.`;
    const text = await runProvider(cfg.model, system, prompt);
    try {
      return opts.schema.parse(parseJsonLoose(text));
    } catch (e) {
      lastError = e instanceof Error ? e.message.slice(0, 300) : 'invalid';
    }
  }
  throw new Error(`Model output failed validation: ${lastError}`);
}
