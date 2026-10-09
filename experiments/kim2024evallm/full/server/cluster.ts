// tool_2 assign — k-means clustering of input embeddings (deterministic seeding).

function dist2(a: number[], b: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return s;
}

/** Simple seeded PRNG so clustering is reproducible. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function defaultK(n: number): number {
  return Math.max(1, Math.min(20, Math.round(Math.sqrt(n / 2))));
}

/** Returns a cluster label per vector (input_clusters). k-means++ initialisation. */
export function kmeans(vectors: number[][], k = defaultK(vectors.length), iterations = 50, seed = 42): number[] {
  const n = vectors.length;
  if (n === 0) return [];
  k = Math.min(k, n);
  const rand = mulberry32(seed);
  const centroids: number[][] = [vectors[Math.floor(rand() * n)].slice()];
  while (centroids.length < k) {
    const d = vectors.map((v) => Math.min(...centroids.map((c) => dist2(v, c))));
    const total = d.reduce((a, b) => a + b, 0);
    if (total === 0) break;
    let r = rand() * total;
    let idx = 0;
    while (idx < n - 1 && (r -= d[idx]) > 0) idx++;
    centroids.push(vectors[idx].slice());
  }
  let labels = new Array<number>(n).fill(0);
  for (let it = 0; it < iterations; it++) {
    const next = vectors.map((v) => {
      let best = 0;
      let bestD = Infinity;
      centroids.forEach((c, j) => {
        const dd = dist2(v, c);
        if (dd < bestD) {
          bestD = dd;
          best = j;
        }
      });
      return best;
    });
    const changed = next.some((l, i) => l !== labels[i]);
    labels = next;
    centroids.forEach((c, j) => {
      const members = vectors.filter((_, i) => labels[i] === j);
      if (!members.length) return;
      for (let d = 0; d < c.length; d++) c[d] = members.reduce((s, m) => s + m[d], 0) / members.length;
    });
    if (!changed && it > 0) break;
  }
  return labels;
}
