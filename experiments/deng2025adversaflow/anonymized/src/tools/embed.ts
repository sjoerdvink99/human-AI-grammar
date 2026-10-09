/** Process 4 · [tool_4 translate]: text → numeric vectors (hashed TF-IDF, L2-normalised). Also used by tool_2. */
export const DIM = 512;

const STOP = new Set(
  'a an the and or of to in on for with is are be this that it as by at from your you into each its their these those'.split(' '),
);

export function tokenize(text: string): string[] {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const toks = words.filter((w) => !STOP.has(w));
  const bigrams = toks.slice(1).map((w, i) => `${toks[i]}_${w}`);
  return [...toks, ...bigrams];
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % DIM;
}

export function fitIdf(texts: string[]): Float64Array {
  const df = new Float64Array(DIM);
  for (const t of texts) for (const b of new Set(tokenize(t).map(hash))) df[b]++;
  const idf = new Float64Array(DIM);
  for (let i = 0; i < DIM; i++) idf[i] = Math.log((1 + texts.length) / (1 + df[i])) + 1;
  return idf;
}

export function vectorize(text: string, idf: Float64Array): number[] {
  const v = new Array<number>(DIM).fill(0);
  for (const tok of tokenize(text)) v[hash(tok)] += 1;
  let norm = 0;
  for (let i = 0; i < DIM; i++) {
    v[i] *= idf[i];
    norm += v[i] * v[i];
  }
  norm = Math.sqrt(norm) || 1;
  return v.map((x) => x / norm);
}

export const cosine = (a: number[], b: number[]) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};

export function embedTexts(texts: string[]): number[][] {
  const idf = fitIdf(texts);
  return texts.map((t) => vectorize(t, idf));
}
