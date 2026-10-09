// model_3 translate — embed dataset inputs. One function so the embedding provider can be swapped.

let extractorPromise: Promise<any> | null = null;

async function loadExtractor() {
  if (process.env.EMBEDDINGS === 'tfidf') throw new Error('local embedding model disabled');
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const { pipeline } = await import('@huggingface/transformers');
      return pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2');
    })();
    extractorPromise.catch(() => (extractorPromise = null));
  }
  return extractorPromise;
}

export async function embedTexts(texts: string[]): Promise<{ vectors: number[][]; method: string }> {
  try {
    const extractor = await loadExtractor();
    const vectors: number[][] = [];
    const batch = 32;
    for (let i = 0; i < texts.length; i += batch) {
      const out = await extractor(texts.slice(i, i + batch), { pooling: 'mean', normalize: true });
      vectors.push(...(out.tolist() as number[][]));
    }
    return { vectors, method: 'all-MiniLM-L6-v2 (local sentence embedding model)' };
  } catch (err) {
    console.warn('[embed] falling back to hashed TF-IDF:', (err as Error).message);
    return { vectors: hashedTfidf(texts), method: 'hashed TF-IDF (fallback)' };
  }
}

/** Fallback vectorizer: hashed bag of words with TF-IDF weighting, L2-normalised. */
export function hashedTfidf(texts: string[], dims = 512): number[][] {
  const tokenized = texts.map((t) => t.toLowerCase().match(/[a-z0-9À-￿]+/g) ?? []);
  const df = new Map<string, number>();
  for (const toks of tokenized) for (const t of new Set(toks)) df.set(t, (df.get(t) ?? 0) + 1);
  return tokenized.map((toks) => {
    const v = new Array<number>(dims).fill(0);
    for (const t of toks) {
      const idf = Math.log((1 + texts.length) / (1 + (df.get(t) ?? 0))) + 1;
      v[hash(t) % dims] += idf;
    }
    const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
    return v.map((x) => x / norm);
  });
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
