// model_1 translate: sentences -> unit-normalised sentence embeddings.
// Uses a local sentence-transformer (no API key). Falls back to a hashed bag-of-words
// embedding if the model cannot be downloaded, so the app stays runnable offline.
import { normalize } from './vec.ts';

const MODEL_ID = process.env.SYSTEMX_EMBED_MODEL ?? 'Xenova/all-MiniLM-L6-v2';
export const FALLBACK_DIM = 512;

type Extractor = (texts: string[], opts: object) => Promise<{ tolist(): number[][] }>;
let extractorPromise: Promise<Extractor | null> | null = null;
export let embedBackend = 'loading';

async function getExtractor(): Promise<Extractor | null> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      try {
        const { pipeline } = await import('@huggingface/transformers');
        const ex = (await pipeline('feature-extraction', MODEL_ID, { dtype: 'fp32' })) as unknown as Extractor;
        embedBackend = MODEL_ID;
        return ex;
      } catch (e) {
        console.warn('[embed] falling back to hashed embeddings:', (e as Error).message);
        embedBackend = 'hashed-bow-fallback';
        return null;
      }
    })();
  }
  return extractorPromise;
}

export async function embed(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const ex = await getExtractor();
  if (!ex) return texts.map(hashedEmbedding);
  const out: number[][] = [];
  const B = 64;
  for (let i = 0; i < texts.length; i += B) {
    const t = await ex(texts.slice(i, i + B), { pooling: 'mean', normalize: true });
    out.push(...t.tolist());
  }
  return out;
}

function hashedEmbedding(text: string): number[] {
  const v = new Array(FALLBACK_DIM).fill(0);
  const toks = text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
  const grams = [...toks, ...toks.slice(1).map((t, i) => toks[i] + '_' + t)];
  for (const g of grams) {
    let h = 2166136261;
    for (let i = 0; i < g.length; i++) h = Math.imul(h ^ g.charCodeAt(i), 16777619);
    v[Math.abs(h) % FALLBACK_DIM] += h & 1 ? 1 : -1;
  }
  return normalize(v);
}
