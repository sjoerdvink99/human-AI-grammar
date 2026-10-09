// tool_1 (vector search half): cosine top-k, diverse representative sampling, cluster representatives.

export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return dot / (Math.sqrt(na * nb) || 1);
}

/** Top-k items by cosine similarity to `query`. */
export function topK<T extends { vector?: number[] }>(items: T[], query: number[], k: number): { item: T; score: number }[] {
  return items
    .filter((i) => i.vector)
    .map((item) => ({ item, score: cosine(item.vector!, query) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/**
 * Representative content without a query: maximal marginal relevance around the
 * corpus centroid, so the sample is both typical and diverse (and spread across pages).
 */
export function mmrRepresentative<T extends { vector?: number[] }>(items: T[], k: number, lambda = 0.5): T[] {
  const vs = items.filter((i) => i.vector);
  if (vs.length <= k) return vs;
  const dim = vs[0].vector!.length;
  const centroid = new Array(dim).fill(0);
  for (const i of vs) for (let d = 0; d < dim; d++) centroid[d] += i.vector![d] / vs.length;
  const rel = vs.map((i) => cosine(i.vector!, centroid));
  const chosen: number[] = [];
  const maxSim = new Array(vs.length).fill(-1);
  while (chosen.length < k) {
    let best = -1, bestScore = -Infinity;
    for (let i = 0; i < vs.length; i++) {
      if (chosen.includes(i)) continue;
      const s = lambda * rel[i] - (1 - lambda) * (chosen.length ? maxSim[i] : 0);
      if (s > bestScore) { bestScore = s; best = i; }
    }
    chosen.push(best);
    for (let i = 0; i < vs.length; i++) maxSim[i] = Math.max(maxSim[i], cosine(vs[i].vector!, vs[best].vector!));
  }
  return chosen.map((i) => vs[i]);
}

/** For each cluster, the `n` members closest to the cluster centroid. */
export function representativesByCluster(vectors: number[][], labels: number[], centroids: number[][], n: number): Record<number, number[]> {
  const out: Record<number, number[]> = {};
  centroids.forEach((c, k) => {
    out[k] = labels
      .map((l, i) => ({ l, i }))
      .filter((x) => x.l === k)
      .map(({ i }) => ({ i, s: cosine(vectors[i], c) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, n)
      .map((x) => x.i);
  });
  return out;
}
