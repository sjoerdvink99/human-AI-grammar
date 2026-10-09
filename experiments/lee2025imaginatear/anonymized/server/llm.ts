// The single model provider function. Every [model_n op] step in the design calls callModel().
// Default provider: the locally installed Claude Code CLI (`claude -p --output-format json`),
// started with CLAUDECODE removed from the environment. Swap the provider by replacing runClaudeCli.
import { spawn } from 'node:child_process';
import { z } from 'zod';
import { DATA_DIR } from './store.js';

export interface ModelCall<T extends z.ZodType> {
  role: string; // design actor, e.g. "model_3 extract"
  system: string; // role instructions
  prompt: string; // built only from the representations in the preceding state
  schema: T; // validated output
  images?: string[]; // absolute file paths the model must look at
  timeoutMs?: number;
}

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
let active = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (active < MAX_CONCURRENT) {
    active++;
    return;
  }
  await new Promise<void>((res) => queue.push(res));
  active++;
}
function release() {
  active--;
  queue.shift()?.();
}

export const modelLog: { role: string; ms: number; ok: boolean; at: string; error?: string }[] = [];

export async function callModel<T extends z.ZodType>(call: ModelCall<T>): Promise<z.infer<T>> {
  const jsonSchema = simplifySchema(z.toJSONSchema(call.schema, { target: 'draft-7' })) as Record<string, unknown>;
  delete jsonSchema.$schema;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const t0 = Date.now();
    await acquire();
    try {
      const raw = await runClaudeCli(call, jsonSchema, attempt > 0 ? String(lastErr) : undefined);
      const parsed = call.schema.safeParse(raw);
      if (!parsed.success) throw new Error(`invalid output: ${parsed.error.message.slice(0, 400)}`);
      modelLog.push({ role: call.role, ms: Date.now() - t0, ok: true, at: new Date().toISOString() });
      return parsed.data;
    } catch (e) {
      lastErr = e;
      modelLog.push({ role: call.role, ms: Date.now() - t0, ok: false, at: new Date().toISOString(), error: String(e).slice(0, 300) });
    } finally {
      release();
    }
  }
  throw new Error(`${call.role} failed: ${String(lastErr)}`);
}

function runClaudeCli(call: ModelCall<z.ZodType>, jsonSchema: Record<string, unknown>, retryNote?: string): Promise<unknown> {
  const imageNote = call.images?.length
    ? `\n\nFirst use the Read tool to look at these image files, in this order:\n${call.images.map((p, i) => `${i + 1}. ${p}`).join('\n')}\n`
    : '';
  const prompt =
    `${call.system}\n${imageNote}\n${call.prompt}` +
    (retryNote ? `\n\nA previous attempt failed (${retryNote.slice(0, 300)}). Follow the schema exactly.` : '');
  const args = ['-p', prompt, '--output-format', 'json', '--json-schema', JSON.stringify(jsonSchema)];
  if (call.images?.length) args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', DATA_DIR);
  else args.push('--tools', '');
  if (process.env.CLAUDE_MODEL) args.push('--model', process.env.CLAUDE_MODEL);
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, { env, cwd: DATA_DIR, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`${call.role}: timeout`));
    }, call.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const env = JSON.parse(out);
        if (env.is_error) return reject(new Error(`CLI error: ${String(env.result).slice(0, 300)}`));
        if (env.structured_output !== undefined && env.structured_output !== null) return resolve(env.structured_output);
        resolve(extractJson(String(env.result ?? '')));
      } catch (e) {
        reject(new Error(`CLI exit ${code}: ${(err || out).slice(0, 400)} ${String(e)}`));
      }
    });
  });
}

/** Tuples (array-form `items`) are not accepted by the API: send fixed-length arrays instead; zod still checks the tuple. */
function simplifySchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(simplifySchema);
  if (!node || typeof node !== 'object') return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) out[k] = simplifySchema(v);
  if (Array.isArray(out.items)) {
    const items = out.items as unknown[];
    out.items = items[0];
    out.minItems = items.length;
    out.maxItems = items.length;
    delete out.additionalItems;
  }
  return out;
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf('}'), body.lastIndexOf(']')) + 1));
}
