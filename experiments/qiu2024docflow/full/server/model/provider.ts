// The single model-provider boundary. Every model step (model_1, model_2) goes through callModel().
// Swap this file to change provider (e.g. an HTTP API, a local embedding model).
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const CACHE_DIR = path.resolve('data/cache/model');
mkdirSync(CACHE_DIR, { recursive: true });

const MAX_CONCURRENT = Number(process.env.MODEL_CONCURRENCY ?? 4);
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 180_000);
let active = 0;
const waiting: (() => void)[] = [];
async function acquire() {
  if (active < MAX_CONCURRENT) { active++; return; }
  await new Promise<void>((r) => waiting.push(r));
  active++;
}
function release() {
  active--;
  waiting.shift()?.();
}

export interface ModelCall {
  /** model role, used for logging only: 'model_1' | 'model_2' */
  role: string;
  /** CLI model alias, e.g. 'haiku' or 'sonnet' */
  model: string;
  prompt: string;
}

function runClaude(model: string, prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const child = spawn('claude', ['-p', '--output-format', 'json', '--model', model], {
      env,
      cwd: process.env.MODEL_CWD ?? '/tmp',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('model call timed out')); }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      try {
        const parsed = JSON.parse(out);
        if (parsed.is_error) return reject(new Error(String(parsed.result ?? 'model error')));
        resolve(String(parsed.result ?? ''));
      } catch {
        reject(new Error(`claude CLI failed (code ${code}): ${err || out}`.slice(0, 500)));
      }
    });
    child.stdin.end(prompt);
  });
}

/** Call the model and return its raw text. Results are cached on disk by (model, prompt). */
export async function callModel(call: ModelCall): Promise<string> {
  const key = createHash('sha256').update(call.model + '\n' + call.prompt).digest('hex');
  const file = path.join(CACHE_DIR, key + '.json');
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).text;
  await acquire();
  try {
    const t0 = Date.now();
    const text = await runClaude(call.model, call.prompt);
    console.log(`[${call.role}] ${call.model} ${Date.now() - t0}ms`);
    writeFileSync(file, JSON.stringify({ role: call.role, model: call.model, text }));
    return text;
  } finally {
    release();
  }
}

/** Extract the first JSON value from model text. */
export function parseJSON(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/g, '');
  const starts = [cleaned.indexOf('{'), cleaned.indexOf('[')].filter((i) => i >= 0);
  if (!starts.length) throw new Error('no JSON in model output');
  const start = Math.min(...starts);
  const end = cleaned[start] === '[' ? cleaned.lastIndexOf(']') : cleaned.lastIndexOf('}');
  return JSON.parse(cleaned.slice(start, end + 1));
}

/** Call the model expecting JSON; validate it, retrying once with a corrective note. */
export async function callModelJSON<T>(call: ModelCall, validate: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt = attempt === 0 ? call.prompt : call.prompt + '\n\nIMPORTANT: your previous answer was not valid. Return ONLY the JSON, exactly in the requested shape.';
    try {
      return validate(parseJSON(await callModel({ ...call, prompt })));
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`model output invalid: ${(lastErr as Error)?.message}`);
}
