// model_1: sentence transformer embedding model (all-MiniLM-L6-v2 via transformers.js).
// Falls back to a deterministic hashed n-gram embedding when the model cannot load.
import { pipeline, env } from '@huggingface/transformers';

env.cacheDir = './.cache/models';

export const EMBED_MODEL = process.env.EMBED_MODEL ?? 'Xenova/all-MiniLM-L6-v2';
export let embeddingBackend: 'transformer' | 'hashing' = 'transformer';

type Extractor = (texts: string[], opts: object) => Promise<{ tolist(): number[][] }>;
let extractorPromise: Promise<Extractor | null> | null = null;

function getExtractor() {
  extractorPromise ??= (pipeline('feature-extraction', EMBED_MODEL) as unknown as Promise<Extractor>).catch((e) => {
    console.warn('[embed] transformer unavailable, using hashing fallback:', String(e).slice(0, 200));
    embeddingBackend = 'hashing';
    return null;
  });
  return extractorPromise;
}

const HASH_DIM = 384;
function hashEmbed(text: string): number[] {
  const v = new Array(HASH_DIM).fill(0);
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ')} `;
  const add = (s: string, w: number) => {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    v[Math.abs(h) % HASH_DIM] += (h & 1 ? 1 : -1) * w;
  };
  for (let i = 0; i < t.length - 3; i++) add(t.slice(i, i + 3), 1);
  for (const w of t.split(/\s+/).filter(Boolean)) add('w:' + w, 2);
  return normalize(v);
}

export function normalize(v: number[]): number[] {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

export async function embed(texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const ex = await getExtractor();
  if (!ex) return texts.map(hashEmbed);
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 64) {
    const res = await ex(texts.slice(i, i + 64), { pooling: 'mean', normalize: true });
    out.push(...res.tolist());
  }
  return out;
}

export function cosine(a: number[], b: number[]): number {
  let d = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return d / (Math.sqrt(na * nb) || 1);
}
