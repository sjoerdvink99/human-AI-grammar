// Model provider. Every generative/evaluative model step goes through callModel();
// swap the implementation here to change provider. Embeddings (model_3) go through embed().
import { spawn } from 'node:child_process';
import { tfidfVectors } from './tfidf.ts';

export interface ModelCall {
  /** Design actor, e.g. "model_1"; used for logging. */
  role: string;
  /** Model alias passed to the provider (e.g. "haiku", "sonnet"). */
  model: string;
  system: string;
  prompt: string;
  /** JSON Schema the output must satisfy. */
  schema: object;
}

const TIMEOUT_MS = 180_000;

/** Calls the locally installed Claude Code CLI and returns validated structured output. */
export async function callModel<T>(call: ModelCall, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return (await runClaude(call)) as T;
    } catch (e) {
      lastErr = e;
      console.warn(`[${call.role}] attempt ${i + 1} failed:`, (e as Error).message);
    }
  }
  throw lastErr;
}

function runClaude(call: ModelCall): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const args = [
      '-p',
      '--output-format', 'json',
      '--model', call.model,
      '--tools', '',
      '--system-prompt', call.system,
      '--json-schema', JSON.stringify(call.schema),
    ];
    const child = spawn('claude', args, { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('model call timed out'));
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
        const envelope = JSON.parse(out);
        if (envelope.is_error) throw new Error(`claude error: ${envelope.result ?? envelope.subtype}`);
        const data = envelope.structured_output ?? extractJson(envelope.result);
        if (data === undefined) throw new Error('no structured output');
        resolve(data);
      } catch (e) {
        reject(new Error(`claude exited ${code}: ${(e as Error).message} ${err.slice(0, 300)}`));
      }
    });
    child.stdin.end(call.prompt);
  });
}

function extractJson(text: unknown): unknown {
  if (typeof text !== 'string') return undefined;
  const m = text.match(/\{[\s\S]*\}/);
  return m ? JSON.parse(m[0]) : undefined;
}

// ---- model_3 translate: text -> embedding vectors ----

let extractorPromise: Promise<any> | null = null;
let embeddingBackend: 'minilm' | 'tfidf' = 'minilm';

/** Embeds texts with a local learned sentence-embedding model; TF-IDF fallback. */
export async function embed(texts: string[]): Promise<{ vectors: number[][]; backend: string }> {
  if (embeddingBackend === 'minilm') {
    try {
      if (!extractorPromise) {
        extractorPromise = import('@huggingface/transformers').then((m) => {
          m.env.cacheDir = '.cache/transformers';
          return m.pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
        });
      }
      const extractor = await extractorPromise;
      const out = await extractor(texts, { pooling: 'mean', normalize: true });
      return { vectors: out.tolist() as number[][], backend: 'all-MiniLM-L6-v2' };
    } catch (e) {
      console.warn('[model_3] local embedding model unavailable, falling back to TF-IDF:', (e as Error).message);
      embeddingBackend = 'tfidf';
    }
  }
  return { vectors: tfidfVectors(texts), backend: 'tfidf' };
}
