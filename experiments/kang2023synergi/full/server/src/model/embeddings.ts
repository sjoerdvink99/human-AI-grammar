/**
 * Embedding models. model_1 embeds clip passages and graph-node texts for ranking;
 * model_2 embeds citing sentences. Both go through `embed(role, texts)` so either can be
 * swapped independently. Default: local sentence-transformer (all-MiniLM-L6-v2) via
 * @huggingface/transformers; fallback: hashed TF-IDF bag of words if the model can't load.
 */
type Extractor = (texts: string[], opts: object) => Promise<{ tolist(): number[][] }>;

const MODEL_BY_ROLE: Record<string, string> = {
  model_1: process.env.EMBED_MODEL_1 || 'Xenova/all-MiniLM-L6-v2',
  model_2: process.env.EMBED_MODEL_2 || 'Xenova/all-MiniLM-L6-v2',
};

const loaded = new Map<string, Promise<Extractor | null>>();

async function load(name: string): Promise<Extractor | null> {
  if (process.env.EMBED_FALLBACK === '1') return null;
  if (!loaded.has(name)) {
    loaded.set(
      name,
      (async () => {
        try {
          const { pipeline } = await import('@huggingface/transformers');
          const p = await pipeline('feature-extraction', name, { dtype: 'fp32' });
          return p as unknown as Extractor;
        } catch (e) {
          console.warn(`[embed] could not load ${name}, using hashed TF-IDF fallback:`, (e as Error).message);
          return null;
        }
      })(),
    );
  }
  return loaded.get(name)!;
}

export async function embed(role: 'model_1' | 'model_2', texts: string[]): Promise<number[][]> {
  if (texts.length === 0) return [];
  const extractor = await load(MODEL_BY_ROLE[role]);
  if (!extractor) return hashedTfidf(texts);
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 32) {
    const batch = texts.slice(i, i + 32).map((t) => t.slice(0, 1000));
    const res = await extractor(batch, { pooling: 'mean', normalize: true });
    out.push(...res.tolist());
  }
  return out;
}

const STOP = new Set(
  'the a an of and or to in on for with by from as is are was were be been this that these those it its we our their they which at into such than also can has have not but more most using use based via'.split(
    ' ',
  ),
);

export function tokenize(t: string): string[] {
  return t
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

function hashedTfidf(texts: string[], dim = 512): number[][] {
  const docs = texts.map(tokenize);
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) || 0) + 1);
  return docs.map((d) => {
    const v = new Array(dim).fill(0);
    for (const w of d) {
      let h = 0;
      for (let i = 0; i < w.length; i++) h = (h * 31 + w.charCodeAt(i)) >>> 0;
      v[h % dim] += Math.log(1 + texts.length / (df.get(w) || 1));
    }
    return normalize(v);
  });
}

export function normalize(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

export function cosine(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function mean(vs: number[][]): number[] {
  if (!vs.length) return [];
  const m = new Array(vs[0].length).fill(0);
  for (const v of vs) for (let i = 0; i < v.length; i++) m[i] += v[i];
  return normalize(m);
}
