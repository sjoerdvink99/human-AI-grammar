// model_2 — translate language → numeric (text embeddings).
// The Claude CLI cannot return embedding vectors, so this step uses a small learned
// sentence-embedding model run locally (transformers.js). Swap by changing embed().
import crypto from 'node:crypto';
import { hashingVector } from './tools/text.js';

const MODEL_ID = process.env.EMBED_MODEL || 'Xenova/all-MiniLM-L6-v2';
const cache = new Map(); // sha1(text) -> Float32Array
let extractorPromise = null;
let fallback = process.env.MODEL2_PROVIDER === 'hashing';

async function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = import('@huggingface/transformers').then(({ pipeline }) =>
      pipeline('feature-extraction', MODEL_ID));
  }
  return extractorPromise;
}

const key = (t) => crypto.createHash('sha1').update(t).digest('hex');

/**
 * @param {string[]} texts
 * @returns {Promise<number[][]>} unit-normalised vectors
 */
export async function embed(texts) {
  const missing = [...new Set(texts.filter((t) => !cache.has(key(t))))];
  if (missing.length) {
    let vectors;
    if (!fallback) {
      try {
        const ex = await getExtractor();
        vectors = [];
        for (let i = 0; i < missing.length; i += 32) {
          const batch = missing.slice(i, i + 32).map((t) => t.slice(0, 2000));
          const out = await ex(batch, { pooling: 'mean', normalize: true });
          const [n, d] = out.dims;
          for (let j = 0; j < n; j++) vectors.push(Array.from(out.data.slice(j * d, (j + 1) * d)));
        }
      } catch (e) {
        console.warn('[model_2] embedding model unavailable, falling back to hashing vectors:', e.message);
        fallback = true;
      }
    }
    if (fallback) vectors = missing.map((t) => hashingVector(t, 512));
    missing.forEach((t, i) => cache.set(key(t), vectors[i]));
  }
  return texts.map((t) => cache.get(key(t)));
}

export function embeddingProvider() {
  return fallback ? 'hashing (fallback)' : MODEL_ID;
}
