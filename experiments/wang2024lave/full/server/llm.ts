/**
 * Model provider boundary. Every model step in the design goes through
 * `callModel` (model_1, model_2, model_3) or `embed` (model_4).
 * Swap the provider here without touching the process code.
 *
 * Default provider: the locally installed Claude Code CLI
 *   claude -p --output-format json [--json-schema ...]
 * started with the CLAUDECODE environment variable removed.
 */
import { spawn } from 'node:child_process';

/** Model roles from the design's description. */
export type ModelRole =
  | 'vision' // model_1: vision-language model (frame captioning)
  | 'llm' // model_2: large language model (narrations, planning, functions, trimming)
  | 'function'; // model_3: language model for function calling

export interface ModelRequest {
  role: ModelRole;
  system: string;
  prompt: string;
  /** JSON schema for structured output; when given, the parsed object is returned. */
  schema?: object;
  /** Image files the model may read (vision role). */
  imageDir?: string;
}

const MODEL_FOR_ROLE: Record<ModelRole, string> = {
  vision: process.env.MODEL_VISION ?? 'sonnet',
  llm: process.env.MODEL_LLM ?? 'sonnet',
  function: process.env.MODEL_FUNCTION ?? 'haiku',
};

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS ?? 300_000);

export async function callModel<T = string>(req: ModelRequest): Promise<T> {
  const provider = process.env.MODEL_PROVIDER ?? 'claude-cli';
  if (provider === 'claude-cli') return claudeCli<T>(req);
  throw new Error(`Unknown MODEL_PROVIDER ${provider}`);
}

function claudeCli<T>(req: ModelRequest): Promise<T> {
  const args = [
    '-p',
    '--output-format', 'json',
    '--model', MODEL_FOR_ROLE[req.role],
    '--no-session-persistence',
    '--system-prompt', req.system,
  ];
  if (req.imageDir) {
    args.push('--tools', 'Read', '--allowedTools', 'Read', '--add-dir', req.imageDir);
  } else {
    args.push('--tools', '');
  }
  if (req.schema) args.push('--json-schema', JSON.stringify(req.schema));

  const env = { ...process.env };
  delete env.CLAUDECODE;

  return new Promise<T>((resolve, reject) => {
    const child = spawn(process.env.CLAUDE_BIN ?? 'claude', args, {
      env,
      cwd: req.imageDir ?? process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`Model call timed out after ${TIMEOUT_MS} ms`));
    }, TIMEOUT_MS);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      let parsed: any;
      try {
        parsed = JSON.parse(out);
      } catch {
        return reject(new Error(`claude CLI exited ${code}: ${err || out}`.slice(0, 2000)));
      }
      if (parsed.is_error) return reject(new Error(`Model error: ${parsed.result ?? parsed.subtype}`));
      if (req.schema) {
        if (parsed.structured_output !== undefined) return resolve(parsed.structured_output as T);
        try {
          return resolve(extractJson(parsed.result) as T);
        } catch (e) {
          return reject(new Error(`Model returned invalid JSON: ${String(parsed.result).slice(0, 500)}`));
        }
      }
      resolve(String(parsed.result ?? '') as T);
    });
    child.stdin.end(req.prompt);
  });
}

export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1] : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new Error('no JSON');
  return JSON.parse(body.slice(start, Math.max(body.lastIndexOf('}'), body.lastIndexOf(']')) + 1));
}

/* ------------------------------------------------------------------ */
/* model_4: text embedding model                                       */
/* ------------------------------------------------------------------ */

export const EMBEDDING_DIM = 1536;

/**
 * Text → 1536-dim unit vector. The Claude CLI exposes no embedding endpoint,
 * so the default provider is a local, deterministic hashed bag of word
 * unigrams, bigrams and character trigrams with light stemming. The same
 * function embeds the index and the queries, as the design requires.
 */
export async function embed(text: string): Promise<number[]> {
  const provider = process.env.EMBED_PROVIDER ?? 'hashed';
  if (provider === 'hashed') return hashedEmbedding(text);
  throw new Error(`Unknown EMBED_PROVIDER ${provider}`);
}

const STOP = new Set(
  'a an the and or of to in on at for with by from is are was were be been this that these those it its as into over under while video clip footage shows showing scene'.split(
    ' ',
  ),
);

function stem(w: string) {
  return w.replace(/(ing|ed|es|s|ly)$/, '');
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function hashedEmbedding(text: string): number[] {
  const v = new Array<number>(EMBEDDING_DIM).fill(0);
  const words = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w && !STOP.has(w))
    .map(stem);
  const add = (feature: string, weight: number) => {
    const h = hash(feature);
    v[h % EMBEDDING_DIM] += (h & 0x80000000 ? -1 : 1) * weight;
  };
  words.forEach((w, i) => {
    add('w:' + w, 1);
    if (i > 0) add('b:' + words[i - 1] + '_' + w, 0.5);
    const p = `#${w}#`;
    for (let j = 0; j + 3 <= p.length; j++) add('c:' + p.slice(j, j + 3), 0.15);
  });
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}
