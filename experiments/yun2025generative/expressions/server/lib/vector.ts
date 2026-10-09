// Deterministic vector utilities (tool_1 match, tool_3 assign).

export const DIM = 512;

const STOP = new Set(
  'a an and are as at be been but by can could did do does for from had has have how i if in into is it its just me my not of on or our so than that the their them then there these they this to too us was we were what when where which who why will with would you your very really also get got app'.split(
    ' ',
  ),
);

function stem(w: string): string {
  return w
    .replace(/(ies)$/, 'y')
    .replace(/(ing|ed|es|s)$/, '')
    .replace(/(.)\1$/, '$1');
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => w.length > 1 && !STOP.has(w)).map(stem);
}

function fnv(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Hashed bag-of-terms (unigrams + bigrams), sublinear tf, L2-normalised. */
export function hashVector(text: string): number[] {
  const v = new Array(DIM).fill(0);
  const toks = tokenize(text);
  const feats = [...toks, ...toks.slice(1).map((t, i) => toks[i] + '_' + t)];
  const tf = new Map<string, number>();
  for (const f of feats) tf.set(f, (tf.get(f) ?? 0) + 1);
  for (const [f, n] of tf) {
    const h = fnv(f);
    const sign = h & 1 ? 1 : -1;
    v[h % DIM] += sign * (1 + Math.log(n)) * (f.includes('_') ? 0.5 : 1);
  }
  return normalize(v);
}

export function normalize(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  return n ? v.map((x) => x / n) : v;
}

export function addInto(target: number[], v: number[], w = 1) {
  for (let i = 0; i < target.length; i++) target[i] += v[i] * w;
}

export function cosine(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** tool_1 match: indices of the k vectors most similar to the query */
export function topK(query: number[], vectors: number[][], k: number): { index: number; score: number }[] {
  return vectors
    .map((v, index) => ({ index, score: cosine(query, v) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/** seeded PRNG for reproducible clustering */
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** tool_3 assign: k-means (k-means++ init, cosine on normalised vectors). */
export function kmeans(vectors: number[][], k: number, iters = 30, seed = 7): { labels: number[]; centroids: number[][] } {
  const n = vectors.length;
  k = Math.max(1, Math.min(k, n));
  const rand = rng(seed);
  const centroids: number[][] = [vectors[Math.floor(rand() * n)]];
  while (centroids.length < k) {
    const d = vectors.map((v) => Math.min(...centroids.map((c) => 1 - cosine(v, c))));
    const sum = d.reduce((a, b) => a + b, 0);
    let r = rand() * sum;
    let idx = 0;
    for (; idx < n - 1; idx++) {
      r -= d[idx];
      if (r <= 0) break;
    }
    centroids.push(vectors[idx]);
  }
  let labels = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = vectors.map((v) => {
      let best = 0;
      let bs = -Infinity;
      centroids.forEach((c, j) => {
        const s = cosine(v, c);
        if (s > bs) (bs = s), (best = j);
      });
      return best;
    });
    const changed = next.some((l, i) => l !== labels[i]);
    labels = next;
    for (let j = 0; j < k; j++) {
      const members = vectors.filter((_, i) => labels[i] === j);
      if (!members.length) continue;
      const c = new Array(vectors[0].length).fill(0);
      for (const m of members) addInto(c, m);
      centroids[j] = normalize(c);
    }
    if (!changed && it > 0) break;
  }
  return { labels, centroids };
}
