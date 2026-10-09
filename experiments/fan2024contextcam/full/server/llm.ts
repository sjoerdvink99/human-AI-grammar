// The single model-provider boundary. Every model step (model_1 … model_8) goes through callModel().
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with the CLAUDECODE environment variable removed. Swap this file to change provider.
import { spawn } from 'node:child_process';
import type { ZodType } from 'zod';

export interface ModelCall {
  /** Which design actor this call realises, e.g. "model_2 topic agent". Used for logging only. */
  actor: string;
  /** Role-specific system prompt (distinct per model_n). */
  system: string;
  /** User prompt, built only from the representations in the preceding state. */
  prompt: string;
  /** Local image files the model may look at (vision, model_8). Enables the Read tool for these dirs only. */
  imageDirs?: string[];
  timeoutMs?: number;
}

const MODEL = process.env.CLAUDE_MODEL || 'sonnet';
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';

export async function callModel(call: ModelCall): Promise<string> {
  const args = ['-p', '--output-format', 'json', '--model', MODEL, '--system-prompt', call.system];
  if (call.imageDirs?.length) {
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', ...call.imageDirs);
  } else {
    args.push('--tools', '');
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const started = Date.now();
  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`${call.actor}: model call timed out`));
    }, call.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`${call.actor}: claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(call.prompt);
  });
  let parsed: { result?: string; is_error?: boolean };
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error(`${call.actor}: could not parse CLI output`);
  }
  if (parsed.is_error || typeof parsed.result !== 'string') {
    throw new Error(`${call.actor}: model error: ${String(parsed.result ?? 'no result').slice(0, 300)}`);
  }
  console.log(`[${call.actor}] ${((Date.now() - started) / 1000).toFixed(1)}s`);
  return parsed.result;
}

/** Extract the first JSON object/array from model text (tolerates ```json fences). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/** Structured model call: validates the output against a schema and retries once with the error. */
export async function callModelJson<T>(call: ModelCall, schema: ZodType<T>, extraCheck?: (v: T) => string | null): Promise<T> {
  let prompt = call.prompt + '\n\nRespond with JSON only, no prose.';
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await callModel({ ...call, prompt });
    try {
      const value = schema.parse(extractJson(text));
      const problem = extractCheck(extraCheck, value);
      if (problem) throw new Error(problem);
      return value;
    } catch (e) {
      if (attempt === 1) throw new Error(`${call.actor}: invalid output: ${(e as Error).message.slice(0, 300)}`);
      prompt = `${call.prompt}\n\nYour previous answer was invalid (${(e as Error).message.slice(0, 300)}). Respond with valid JSON only, matching the requested format exactly.`;
    }
  }
  throw new Error('unreachable');
}

function extractCheck<T>(check: ((v: T) => string | null) | undefined, v: T) {
  return check ? check(v) : null;
}
