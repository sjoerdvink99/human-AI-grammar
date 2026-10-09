// model_2 (embedding model). Swap the provider here.
// Default: all-MiniLM-L6-v2 run locally via @huggingface/transformers.
// Fallback (offline / load failure): hashed TF-IDF-like bag-of-words vectors.

const MODEL_ID = process.env.SYSTEMX_EMBED_MODEL ?? 'Xenova/all-MiniLM-L6-v2';
type Extractor = (texts: string[], opts: object) => Promise<{ tolist(): number[][] }>;
let extractorPromise: Promise<Extractor | null> | null = null;
export let embeddingProvider = 'pending';

function loadExtractor(): Promise<Extractor | null> {
  if (process.env.SYSTEMX_EMBED === 'hash') {
    embeddingProvider = 'hash';
    return Promise.resolve(null);
  }
  extractorPromise ??= (async () => {
    try {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.cacheDir = './.cache/transformers';
      const ex = (await pipeline('feature-extraction', MODEL_ID, { dtype: 'fp32' })) as unknown as Extractor;
      embeddingProvider = MODEL_ID;
      console.log(`[model_2] loaded ${MODEL_ID}`);
      return ex;
    } catch (e) {
      console.warn('[model_2] falling back to hashed bag-of-words embeddings:', (e as Error).message);
      embeddingProvider = 'hash';
      return null;
    }
  })();
  return extractorPromise;
}

/** model_2 translate: text → vector. */
export async function embed(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const ex = await loadExtractor();
  if (!ex) return texts.map(hashEmbed);
  const out: number[][] = [];
  const B = 32;
  for (let i = 0; i < texts.length; i += B) {
    const batch = texts.slice(i, i + B);
    const t = await ex(batch, { pooling: 'mean', normalize: true });
    out.push(...t.tolist());
  }
  return out;
}

const DIM = 512;
const STOP = new Set('the a an and or but of to in on for with is are was were be been it this that i you he she we they my your our their at as by from not no so if do does did have has had just very can will would app'.split(' '));

export function hashEmbed(text: string): number[] {
  const v = new Array(DIM).fill(0);
  const words = text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  for (const w of words) {
    if (STOP.has(w) || w.length < 2) continue;
    const stem = w.replace(/(ing|ed|es|s)$/, '');
    let h = 2166136261;
    for (let i = 0; i < stem.length; i++) h = Math.imul(h ^ stem.charCodeAt(i), 16777619);
    v[Math.abs(h) % DIM] += 1;
  }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

export function warmUpEmbeddings() {
  void loadExtractor();
}
