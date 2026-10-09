// The one place where model calls happen. Swap the provider by reimplementing `callModel`.
// Current provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';

export interface ModelCall {
  /** design actor, e.g. "model_7" — used for logging and per-role model overrides (HAI_MODEL_model_7=haiku) */
  role: string;
  system: string;
  prompt: string;
  /** JSON schema for structured output. Omit with `text: true` to get the raw text answer. */
  schema?: object;
  /** return the plain text result instead of structured JSON (for long single-artifact outputs such as SVG) */
  text?: boolean;
  /** absolute paths of images the model must look at (vision-language steps) */
  images?: string[];
  timeoutMs?: number;
}

/**
 * Default model per design actor. Long-output roles use the fast model: with the larger model the CLI
 * frequently took > 10 minutes to emit a several-KB SVG/mesh during development.
 */
const ROLE_DEFAULTS: Record<string, string> = { model_9: 'haiku', model_11: 'haiku' };

const MAX_CONCURRENT = Number(process.env.HAI_CONCURRENCY ?? 4);
let active = 0;
const queue: (() => void)[] = [];
async function slot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>((r) => queue.push(r));
  active++;
  try { return await fn(); } finally { active--; queue.shift()?.(); }
}

export class ModelError extends Error {}

export function callModel<T>(call: ModelCall): Promise<T> {
  if (process.env.HAI_FAKE_MODEL) return fakeModel<T>(call);
  // one retry: CLI processes occasionally stall or return malformed output
  return slot(() => runClaude<T>(call)).catch((e) => {
    console.warn(`[model] ${call.role} retrying after: ${(e as Error).message.slice(0, 160)}`);
    return slot(() => runClaude<T>(call));
  });
}

function runClaude<T>(call: ModelCall): Promise<T> {
  const model = process.env[`HAI_MODEL_${call.role}`] ?? ROLE_DEFAULTS[call.role] ?? process.env.HAI_MODEL ?? 'sonnet';
  let prompt = call.prompt;
  const args = ['-p', '--output-format', 'json', '--model', model, '--system-prompt', call.system];
  if (!call.text && call.schema) args.push('--json-schema', JSON.stringify(call.schema));
  if (call.images?.length) {
    const dirs = [...new Set(call.images.map((p) => p.slice(0, p.lastIndexOf('/'))))];
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', ...dirs);
    prompt += `\n\nFirst use the Read tool to look at these image files:\n${call.images.map((p) => `- ${p}`).join('\n')}`;
  } else {
    args.push('--tools', '');
  }
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const started = Date.now();
  return new Promise<T>((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new ModelError(`${call.role} timed out`)); }, call.timeoutMs ?? 240_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(new ModelError(`${call.role}: cannot start claude CLI: ${e.message}`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      console.log(`[model] ${call.role} (${model}) ${((Date.now() - started) / 1000).toFixed(1)}s exit=${code}`);
      try {
        const env = JSON.parse(out);
        if (env.is_error) throw new ModelError(`${call.role}: ${env.result ?? env.subtype}`);
        const value = call.text ? String(env.result ?? '') : env.structured_output ?? extractJson(env.result);
        resolve(value as T);
      } catch (e) {
        reject(e instanceof ModelError ? e : new ModelError(`${call.role}: unreadable output (${(e as Error).message}) ${err.slice(0, 300)}`));
      }
    });
    child.stdin.end(prompt);
  });
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON in model output');
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf('}'), body.lastIndexOf(']')) + 1));
}

/** Offline stand-in used by tests (HAI_FAKE_MODEL=1): returns the schema's `examples[0]` if present. */
async function fakeModel<T>(call: ModelCall): Promise<T> {
  const ex = (call.schema as { examples?: unknown[] } | undefined)?.examples?.[0];
  if (ex === undefined) throw new ModelError(`${call.role}: no fake example`);
  return structuredClone(ex) as T;
}
