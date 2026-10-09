// tool_3: clustering algorithm (k-means++ on normalized embeddings, k chosen by silhouette).
function dist2(a: number[], b: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return s;
}

function rng(seed: number) {
  return () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
}

export function kmeans(X: number[][], k: number, seed = 1, iters = 50): number[] {
  const r = rng(seed);
  const C: number[][] = [X[Math.floor(r() * X.length)].slice()];
  while (C.length < k) {
    const d = X.map((x) => Math.min(...C.map((c) => dist2(x, c))));
    const total = d.reduce((a, b) => a + b, 0);
    let t = r() * total, i = 0;
    while (i < d.length - 1 && (t -= d[i]) > 0) i++;
    C.push(X[i].slice());
  }
  let labels = new Array(X.length).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = X.map((x) => { let best = 0, bd = Infinity; C.forEach((c, j) => { const dd = dist2(x, c); if (dd < bd) { bd = dd; best = j; } }); return best; });
    const changed = next.some((l, i) => l !== labels[i]);
    labels = next;
    for (let j = 0; j < k; j++) {
      const members = X.filter((_, i) => labels[i] === j);
      if (members.length) C[j] = members[0].map((_, d) => members.reduce((s, m) => s + m[d], 0) / members.length);
    }
    if (!changed && it > 0) break;
  }
  return labels;
}

function silhouette(X: number[][], labels: number[]): number {
  const n = X.length;
  const sample = n > 300 ? Array.from({ length: 300 }, (_, i) => Math.floor((i * n) / 300)) : X.map((_, i) => i);
  let total = 0;
  for (const i of sample) {
    const byCluster = new Map<number, number[]>();
    for (let j = 0; j < n; j++) if (j !== i) {
      const arr = byCluster.get(labels[j]) ?? []; arr.push(Math.sqrt(dist2(X[i], X[j]))); byCluster.set(labels[j], arr);
    }
    const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
    const own = byCluster.get(labels[i]);
    if (!own?.length) continue;
    const a = mean(own);
    let b = Infinity;
    for (const [c, ds] of byCluster) if (c !== labels[i]) b = Math.min(b, mean(ds));
    total += (b - a) / Math.max(a, b);
  }
  return total / sample.length;
}

/** Assign cluster ids, choosing k in [kMin, kMax] by mean silhouette. */
export function assignClusters(X: number[][], kMin = 4, kMax = 10): number[] {
  if (X.length < kMin * 3) return kmeans(X, Math.max(1, Math.min(X.length, 2)));
  let best: number[] = [], bestS = -Infinity;
  for (let k = kMin; k <= Math.min(kMax, Math.floor(X.length / 5)); k++) {
    const l = kmeans(X, k);
    const s = silhouette(X, l);
    if (s > bestS) { bestS = s; best = l; }
  }
  return best;
}
