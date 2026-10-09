// model_2 — pre-trained sentence embedding model (all-MiniLM-L6-v2, run locally via transformers.js).
let extractorPromise = null;
const cache = new Map(); // text -> number[]

async function extractor() {
  if (!extractorPromise) {
    extractorPromise = import('@huggingface/transformers').then(({ pipeline }) =>
      pipeline('feature-extraction', process.env.EMBED_MODEL || 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8' })
    );
  }
  return extractorPromise;
}

/**
 * model_2 translate: texts -> review_embeddings.
 * @param {string[]} texts
 * @returns {Promise<number[][]>}
 */
export async function embedTexts(texts) {
  const todo = [...new Set(texts.filter((t) => !cache.has(t)))];
  if (todo.length) {
    const fx = await extractor();
    for (let i = 0; i < todo.length; i += 32) {
      const batch = todo.slice(i, i + 32);
      const out = await fx(batch, { pooling: 'mean', normalize: true });
      const rows = out.tolist();
      batch.forEach((t, j) => cache.set(t, rows[j]));
    }
  }
  return texts.map((t) => cache.get(t));
}
