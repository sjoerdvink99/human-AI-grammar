/**
 * Model provider. Every model step in the design goes through this module:
 *  - callModel(): model_1 (generative LLM) — one function, swappable provider.
 *  - embed():     model_2 (translate text -> numeric vector).
 *
 * Default provider: the locally installed Claude Code CLI
 * (`claude -p --output-format json`, launched with CLAUDECODE removed from the env).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { hashVector, addInto, normalize, DIM } from '../lib/vector.ts';
import { readJson, writeJson } from '../lib/db.ts';

export interface ModelRequest {
  /** which model role is calling (for logging / configuration) */
  role: 'model_1' | 'model_2';
  system: string;
  prompt: string;
  /** JSON schema for structured output */
  schema: object;
  model?: string;
}

const PROVIDER = process.env.MODEL_PROVIDER ?? 'claude-cli';
const MODEL_1 = process.env.MODEL_1 ?? 'sonnet';
const MODEL_2 = process.env.MODEL_2 ?? 'haiku';
const MAX_CONCURRENCY = Number(process.env.MODEL_CONCURRENCY ?? 4);
const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 240_000);

// ---------- simple concurrency limiter ----------
let active = 0;
const queue: (() => void)[] = [];
async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENCY) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
  }
}

function runClaudeCli(req: ModelRequest): Promise<unknown> {
  const model = req.model ?? (req.role === 'model_2' ? MODEL_2 : MODEL_1);
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', model,
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', req.system,
    '--json-schema', JSON.stringify(req.schema),
  ];
  const env = { ...process.env };
  delete env.CLAUDECODE;
  return new Promise((resolve, reject) => {
    const child = spawn('claude', args, { env, cwd: process.env.MODEL_CWD ?? '/tmp' });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`claude CLI timed out after ${TIMEOUT_MS} ms`));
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
        if (parsed.is_error) return reject(new Error(`claude CLI error: ${parsed.result ?? parsed.subtype}`));
        if (parsed.structured_output !== undefined) return resolve(parsed.structured_output);
        // Fallback: parse the textual result as JSON
        const text: string = parsed.result ?? '';
        const m = text.match(/\{[\s\S]*\}/);
        if (!m) return reject(new Error('Model returned no JSON'));
        resolve(JSON.parse(m[0]));
      } catch {
        reject(new Error(`claude CLI failed (exit ${code}): ${err.slice(0, 500) || out.slice(0, 500)}`));
      }
    });
    child.stdin.end(req.prompt);
  });
}

/** The single swap point for generative / structured model calls. */
export async function callModel<T>(req: ModelRequest, validate?: (v: unknown) => T): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await withSlot(() => {
        switch (PROVIDER) {
          case 'claude-cli':
            return runClaudeCli(req);
          default:
            throw new Error(`Unknown MODEL_PROVIDER ${PROVIDER}`);
        }
      });
      return validate ? validate(raw) : (raw as T);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

// ---------- model_2: embeddings ----------

const EMBED_PROVIDER = process.env.EMBED_PROVIDER ?? 'claude-concepts';
const CACHE_FILE = 'embed-cache.json';
let cache: Record<string, string[]> | null = null;
function getCache() {
  if (!cache) cache = readJson<Record<string, string[]>>(CACHE_FILE, {});
  return cache;
}
const hashText = (t: string) => createHash('sha1').update(t).digest('hex');

const CONCEPT_SYSTEM = `You are a semantic indexing model. For each numbered text, output 8-15 short concept terms (1-3 words each) that capture what the text is about: its topics, the problems or intents it expresses, and common synonyms or paraphrases someone might use when searching for it. Use lowercase. Include implied topics, not only words that appear in the text.`;

const CONCEPT_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: { i: { type: 'integer' }, concepts: { type: 'array', items: { type: 'string' } } },
        required: ['i', 'concepts'],
      },
    },
  },
  required: ['items'],
};

async function conceptsFor(texts: string[], onProgress?: (msg: string) => void): Promise<string[][]> {
  const c = getCache();
  const keys = texts.map(hashText);
  const missing = [...new Set(keys.map((k, i) => (c[k] ? -1 : i)).filter((i) => i >= 0))];
  const uniqueMissing: number[] = [];
  const seen = new Set<string>();
  for (const i of missing) if (!seen.has(keys[i])) (seen.add(keys[i]), uniqueMissing.push(i));
  const BATCH = 30;
  const batches: number[][] = [];
  for (let b = 0; b < uniqueMissing.length; b += BATCH) batches.push(uniqueMissing.slice(b, b + BATCH));
  let done = 0;
  await Promise.all(
    batches.map(async (batch) => {
      const prompt = batch.map((idx, j) => `[${j}] ${texts[idx].slice(0, 1200).replace(/\s+/g, ' ')}`).join('\n\n');
      const res = await callModel<{ items: { i: number; concepts: string[] }[] }>({
        role: 'model_2',
        system: CONCEPT_SYSTEM,
        prompt: `Texts:\n\n${prompt}\n\nReturn one item per text index (0-${batch.length - 1}).`,
        schema: CONCEPT_SCHEMA,
      });
      for (const it of res.items ?? []) {
        const idx = batch[it.i];
        if (idx !== undefined && Array.isArray(it.concepts)) c[keys[idx]] = it.concepts.map(String).slice(0, 20);
      }
      // texts the model skipped get an empty concept list (term-only vector)
      for (const idx of batch) if (!c[keys[idx]]) c[keys[idx]] = [];
      done += batch.length;
      onProgress?.(`Embedded ${done}/${uniqueMissing.length} new texts`);
    }),
  );
  if (uniqueMissing.length) writeJson(CACHE_FILE, c);
  return keys.map((k) => c[k] ?? []);
}

/**
 * model_2 translate: text -> numeric vector (DIM-dimensional, L2-normalised).
 * 'claude-concepts' (default): the Claude CLI translates each text into concept terms; the
 *   vector is the hashed bag of the text's own terms plus the concept terms.
 * 'local': hashed bag of terms only (no model; for offline use).
 */
export async function embed(texts: string[], onProgress?: (msg: string) => void): Promise<number[][]> {
  const concepts = EMBED_PROVIDER === 'local' ? texts.map(() => []) : await conceptsFor(texts, onProgress);
  return texts.map((t, i) => {
    const v = new Array(DIM).fill(0);
    addInto(v, hashVector(t), 1);
    addInto(v, hashVector(concepts[i].join(' . ')), 1.2);
    return normalize(v);
  });
}
