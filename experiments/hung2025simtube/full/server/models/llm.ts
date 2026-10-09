// The single provider boundary for language / vision-language model calls (model_2, model_3, model_5).
// Implementation: the locally installed Claude Code CLI, `claude -p --output-format json`,
// spawned with CLAUDECODE removed from the environment. Swap this function to change providers.
import { spawn } from 'node:child_process';
import { z } from 'zod';

export interface ModelCall<T> {
  /** which model role in the design this call implements, used for logging */
  role: 'model_2' | 'model_3' | 'model_5';
  system: string;
  prompt: string;
  /** JSON schema passed to the CLI for structured output */
  jsonSchema: Record<string, unknown>;
  /** zod validator applied to the parsed output (the authoritative check) */
  validate: z.ZodType<T>;
  /** absolute paths to images the model may read (vision-language calls) */
  images?: string[];
  /** directories the model is allowed to read from */
  readDirs?: string[];
  retries?: number;
}

const MODEL = process.env.LLM_MODEL || 'sonnet';
const TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS || 180_000);
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';

// Limit concurrency so many parallel CLI processes don't overwhelm the machine.
const MAX_CONCURRENT = Number(process.env.LLM_CONCURRENCY || 4);
let active = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (active < MAX_CONCURRENT) { active++; return; }
  await new Promise<void>((r) => queue.push(r));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

function runCli(args: string[], stdin: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const child = spawn(CLAUDE_BIN, args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) reject(new Error(`claude exited ${code}: ${err.slice(0, 500)}`));
      else resolve(out);
    });
    child.stdin.end(stdin);
  });
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[{[]/);
  if (start < 0) throw new Error('no JSON in model output');
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf('}'), body.lastIndexOf(']')) + 1));
}

export async function callModel<T>(call: ModelCall<T>): Promise<T> {
  const tools = call.images?.length ? 'Read' : '';
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL,
    '--no-session-persistence',
    '--json-schema', JSON.stringify(call.jsonSchema),
    '--system-prompt', call.system,
    '--tools', tools,
  ];
  if (tools) args.push('--allowedTools', 'Read');
  for (const d of call.readDirs ?? []) args.push('--add-dir', d);

  let prompt = call.prompt;
  if (call.images?.length) {
    prompt += `\n\nUse the Read tool to look at these image files before answering:\n${call.images.map((p) => `- ${p}`).join('\n')}`;
  }

  const retries = call.retries ?? 1;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    await acquire();
    try {
      const t0 = Date.now();
      const raw = await runCli(args, prompt);
      const envelope = JSON.parse(raw);
      if (envelope.is_error) throw new Error(`model error: ${String(envelope.result).slice(0, 300)}`);
      const data = envelope.structured_output ?? extractJson(String(envelope.result ?? ''));
      const parsed = call.validate.parse(data);
      console.log(`[${call.role}] ok in ${Date.now() - t0} ms`);
      return parsed;
    } catch (e) {
      lastErr = e;
      console.warn(`[${call.role}] attempt ${attempt + 1} failed:`, (e as Error).message);
    } finally {
      release();
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
