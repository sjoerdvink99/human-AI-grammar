// The single model-provider boundary. Every language-model step (model_2, model_4,
// model_5's decoder, model_6) goes through callModel(). Swap the body of
// runClaudeCli() to change provider.
import { spawn } from 'node:child_process';
import { z } from 'zod';

const MODEL = process.env.CLAUDE_MODEL ?? 'sonnet';
const TIMEOUT_MS = Number(process.env.CLAUDE_TIMEOUT_MS ?? 180_000);
const MAX_CONCURRENT = Number(process.env.CLAUDE_CONCURRENCY ?? 4);

let running = 0;
const waiting: (() => void)[] = [];
async function acquire() {
  if (running < MAX_CONCURRENT) { running++; return; }
  await new Promise<void>((r) => waiting.push(r));
  running++;
}
function release() {
  running--;
  waiting.shift()?.();
}

function runClaudeCli(system: string, prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = ['-p', '--output-format', 'json', '--model', MODEL, '--tools', '', '--no-session-persistence', '--system-prompt', system];
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('Model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? 'unknown'}`));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI exited ${code}: ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Extract the first JSON object/array from a model reply. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('No JSON in model output');
  const open = body[start];
  const close = open === '{' ? '}' : ']';
  const end = body.lastIndexOf(close);
  return JSON.parse(body.slice(start, end + 1));
}

/**
 * Call the language model with a system prompt and user prompt; the reply must be JSON
 * matching `schema`. Invalid output is retried once with the validation error attached.
 */
export async function callModel<T>(opts: { system: string; prompt: string; schema: z.ZodType<T>; label?: string }): Promise<T> {
  const system = `${opts.system}\nRespond with JSON only, no prose, no markdown fences.`;
  await acquire();
  try {
    let prompt = opts.prompt;
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      const t0 = Date.now();
      const raw = await runClaudeCli(system, prompt);
      console.log(`[model] ${opts.label ?? 'call'} ${Date.now() - t0}ms`);
      try {
        return opts.schema.parse(extractJson(raw));
      } catch (e) {
        lastErr = e;
        prompt = `${opts.prompt}\n\nYour previous reply was invalid (${String(e).slice(0, 300)}). Reply again with valid JSON only.`;
      }
    }
    throw lastErr;
  } finally {
    release();
  }
}
