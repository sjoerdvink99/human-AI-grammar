// model_4 (embedding model): local sentence embeddings via transformers.js.
// Fallback when the model cannot be loaded: hashed bag-of-words vectors (deterministic).
import { env, pipeline } from '@huggingface/transformers';
import path from 'node:path';

env.cacheDir = path.resolve('.cache/transformers');
const EMBED_MODEL = process.env.EMBED_MODEL || 'Xenova/all-MiniLM-L6-v2';

type Extractor = (texts: string[], opts: { pooling: 'mean'; normalize: boolean }) => Promise<{ tolist(): number[][] }>;
let extractorPromise: Promise<Extractor | null> | null = null;

function getExtractor() {
  extractorPromise ??= (pipeline('feature-extraction', EMBED_MODEL) as unknown as Promise<Extractor>).catch((e) => {
    console.warn('[model_4] embedding model unavailable, using hashed bag-of-words fallback:', e.message);
    return null;
  });
  return extractorPromise;
}

export function hashedEmbedding(text: string, dim = 512): number[] {
  const v = new Array(dim).fill(0);
  for (const tok of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (tok.length < 3) continue;
    let h = 2166136261;
    for (let i = 0; i < tok.length; i++) h = Math.imul(h ^ tok.charCodeAt(i), 16777619);
    v[Math.abs(h) % dim] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

/** model_4 translate: language -> numeric vectors. Returns the backend used, for the status display. */
export async function embed(texts: string[]): Promise<{ vectors: number[][]; backend: string }> {
  const ex = await getExtractor();
  if (ex) {
    try {
      const out = await ex(texts, { pooling: 'mean', normalize: true });
      return { vectors: out.tolist(), backend: EMBED_MODEL };
    } catch (e) {
      console.warn('[model_4] embedding failed, falling back:', (e as Error).message);
    }
  }
  return { vectors: texts.map((t) => hashedEmbedding(t)), backend: 'hashed bag-of-words (fallback)' };
}
