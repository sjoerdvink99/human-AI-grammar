// model_3 translate: text → embedding vectors.
// Stand-in for a learned text-embedding model (none is available locally without an API key):
// hashed word unigrams/bigrams + character trigrams, TF weighted, L2-normalized.
// Swap embedTexts() for a real embedding provider without touching callers.

const DIM = 1024;
const STOP = new Set(
  'a an the and or of in on at to with its it is are by for from as into over under this that their his her'.split(' '),
);

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % DIM;
}

export function embedText(text: string): number[] {
  const v = new Array<number>(DIM).fill(0);
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
  for (let i = 0; i < words.length; i++) {
    v[hash('w:' + words[i])] += 1;
    if (i + 1 < words.length) v[hash('b:' + words[i] + ' ' + words[i + 1])] += 0.7;
    const w = ` ${words[i]} `;
    for (let j = 0; j + 3 <= w.length; j++) v[hash('c:' + w.slice(j, j + 3))] += 0.3;
  }
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  return texts.map(embedText);
}

export function cosine(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
