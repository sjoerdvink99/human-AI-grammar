// The single model-provider function. Every model step in the app goes through callModel().
// Provider: the locally installed Claude Code CLI (`claude -p --output-format json`).
// To swap providers, replace the body of callModel() — callers only see (request) → parsed JSON.
import { spawn } from 'node:child_process';
import os from 'node:os';

export interface ModelRequest {
  /** Model role from the design (model_1 … model_5), used for config and logging. */
  role: 'model_1' | 'model_2' | 'model_3' | 'model_4' | 'model_5';
  system: string;
  prompt: string;
  /** JSON Schema the output must satisfy. */
  schema: object;
  timeoutMs?: number;
}

const DEFAULT_MODELS: Record<ModelRequest['role'], string> = {
  model_1: process.env.MODEL_1 ?? 'sonnet', // prompt-writing LLM
  model_2: process.env.MODEL_2 ?? 'haiku', // text embedder
  model_3: process.env.MODEL_3 ?? 'sonnet', // image generator (SVG)
  model_4: process.env.MODEL_4 ?? 'haiku', // vision-language matcher
  model_5: process.env.MODEL_5 ?? 'haiku', // captioner
};

const MAX_CONCURRENCY = Number(process.env.MODEL_CONCURRENCY ?? 6);
let running = 0;
const queue: (() => void)[] = [];
async function acquire() {
  if (running < MAX_CONCURRENCY) { running++; return; }
  await new Promise<void>((r) => queue.push(r));
  running++;
}
function release() {
  running--;
  queue.shift()?.();
}

export async function callModel<T>(req: ModelRequest): Promise<T> {
  await acquire();
  const started = Date.now();
  try {
    const out = await runClaude(req);
    console.log(`[${req.role}] ok in ${Date.now() - started} ms`);
    return out as T;
  } catch (e) {
    console.error(`[${req.role}] failed after ${Date.now() - started} ms:`, (e as Error).message);
    throw e;
  } finally {
    release();
  }
}

function runClaude(req: ModelRequest): Promise<unknown> {
  const env = { ...process.env };
  delete env.CLAUDECODE;
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', DEFAULT_MODELS[req.role],
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', req.system,
    '--json-schema', JSON.stringify(req.schema),
  ];
  return new Promise((resolve, reject) => {
    // Run from the temp dir so no project CLAUDE.md is picked up.
    const child = spawn('claude', args, { env, cwd: os.tmpdir(), stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`${req.role} timed out`)); }, req.timeoutMs ?? 180_000);
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(stdout);
        if (parsed.is_error || parsed.subtype !== 'success') throw new Error(parsed.result || parsed.subtype || 'model error');
        if (parsed.structured_output !== undefined) return resolve(parsed.structured_output);
        resolve(extractJson(String(parsed.result ?? '')));
      } catch (e) {
        reject(new Error(`claude exited ${code}: ${(e as Error).message} ${stderr.slice(0, 300)}`));
      }
    });
    child.stdin.end(req.prompt);
  });
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[{[]/);
  if (start < 0) throw new Error('no JSON in model output');
  return JSON.parse(body.slice(start));
}
