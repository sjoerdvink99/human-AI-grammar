// tool_2 assign: deterministic clustering of bullet embeddings into cluster memberships.
// Average-linkage agglomerative clustering on cosine distance; clusters smaller than
// minSize are marked as noise (-1).

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na * nb) || 1);
}

export function clusterVectors(
  vectors: number[][],
  opts: { targetClusters?: number; minSize?: number } = {},
): number[] {
  const n = vectors.length;
  if (n === 0) return [];
  const target = opts.targetClusters ?? Math.max(2, Math.round(Math.sqrt(n / 2)));
  const minSize = opts.minSize ?? 2;
  let clusters: number[][] = vectors.map((_, i) => [i]);
  const sim: number[][] = vectors.map((a) => vectors.map((b) => cosine(a, b)));
  const linkage = (x: number[], y: number[]) => {
    let s = 0;
    for (const i of x) for (const j of y) s += sim[i][j];
    return s / (x.length * y.length);
  };
  while (clusters.length > target) {
    let best = -Infinity, bi = 0, bj = 1;
    for (let i = 0; i < clusters.length; i++)
      for (let j = i + 1; j < clusters.length; j++) {
        const s = linkage(clusters[i], clusters[j]);
        if (s > best) [best, bi, bj] = [s, i, j];
      }
    clusters[bi] = clusters[bi].concat(clusters[bj]);
    clusters.splice(bj, 1);
  }
  const membership = new Array(n).fill(-1);
  let next = 0;
  for (const c of clusters.sort((a, b) => b.length - a.length)) {
    if (c.length < minSize) continue;
    for (const i of c) membership[i] = next;
    next++;
  }
  return membership;
}
