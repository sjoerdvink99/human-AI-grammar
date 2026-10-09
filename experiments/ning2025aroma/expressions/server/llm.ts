// The single boundary for every model step. Swap the provider here.
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment.
import { spawn } from 'node:child_process';
import path from 'node:path';

export type ModelRole = 'model_1' | 'model_2' | 'model_3' | 'model_4';

export interface ModelCall<T> {
  /** which model role of the design this call implements (for logs and per-role config) */
  role: ModelRole;
  /** operation name, e.g. "extract", "evaluate", "assign" */
  operation: string;
  system: string;
  prompt: string;
  /** JSON schema of the structured output */
  schema: object;
  /** absolute paths of images the model must look at */
  images?: string[];
  /** runtime validation of the parsed output; throw to reject */
  validate: (value: unknown) => T;
}

const ROLE_MODEL: Record<ModelRole, string> = {
  model_1: process.env.MODEL_1 ?? 'sonnet', // keyframe vision
  model_2: process.env.MODEL_2 ?? 'sonnet', // sound description
  model_3: process.env.MODEL_3 ?? 'sonnet', // live scene vision + evaluation
  model_4: process.env.MODEL_4 ?? 'sonnet', // conversational assistant
};

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
let running = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (running < MAX_CONCURRENT) { running++; return; }
  await new Promise<void>((r) => queue.push(r));
  running++;
}
function release() {
  running--;
  queue.shift()?.();
}

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  const provider = process.env.LLM_PROVIDER ?? 'claude-cli';
  if (provider !== 'claude-cli') throw new Error(`Unknown LLM_PROVIDER ${provider}`);
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await claudeCli(call);
      return call.validate(raw);
    } catch (e) {
      lastErr = e;
      console.warn(`[${call.role} ${call.operation}] attempt ${attempt + 1} failed:`, (e as Error).message);
    }
  }
  throw lastErr;
}

async function claudeCli(call: ModelCall<unknown>): Promise<unknown> {
  await acquire();
  const started = Date.now();
  try {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    let prompt = call.prompt;
    const args = [
      '-p',
      '--output-format', 'json',
      '--model', ROLE_MODEL[call.role],
      '--json-schema', JSON.stringify(call.schema),
      '--system-prompt', call.system,
    ];
    if (call.images?.length) {
      const dirs = [...new Set(call.images.map((p) => path.dirname(p)))];
      args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', ...dirs);
      prompt += `\n\nUse the Read tool to look at these image files before answering:\n${call.images.map((p) => `- ${p}`).join('\n')}`;
    } else {
      args.push('--tools', '');
    }
    const stdout = await new Promise<string>((resolve, reject) => {
      const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, 180_000);
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (err += d));
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
        else resolve(out);
      });
      child.stdin.end(prompt);
    });
    const envelope = JSON.parse(stdout);
    if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
    console.log(`[${call.role} ${call.operation}] ${Date.now() - started} ms`);
    if (envelope.structured_output !== undefined) return envelope.structured_output;
    return extractJson(String(envelope.result ?? ''));
  } finally {
    release();
  }
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  return JSON.parse(body.slice(start));
}

// --- small validation helpers -------------------------------------------------

export function obj(v: unknown, what = 'output'): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error(`${what} is not an object`);
  return v as Record<string, unknown>;
}
export function str(v: unknown, what: string, { nonEmpty = true } = {}): string {
  if (typeof v !== 'string') throw new Error(`${what} is not a string`);
  const s = v.trim();
  if (nonEmpty && !s) throw new Error(`${what} is empty`);
  return s;
}
export function oneOf<T extends string>(v: unknown, allowed: readonly T[], what: string): T {
  if (typeof v !== 'string' || !allowed.includes(v as T)) throw new Error(`${what} must be one of ${allowed.join(', ')}`);
  return v as T;
}
