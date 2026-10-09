/** Process 10: tool_4 assign — k-means with k chosen by silhouette, deterministic init. r28* -> r32* */
const dist2 = (a: number[], b: number[]) => a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);

export function kmeans(vectors: number[][], k: number, iters = 50): number[] {
  const n = vectors.length;
  if (n === 0) return [];
  k = Math.min(k, n);
  // k-means++ style deterministic init: farthest-point from the first item
  const centers = [vectors[0].slice()];
  while (centers.length < k) {
    let best = 0, bestD = -1;
    vectors.forEach((v, i) => { const d = Math.min(...centers.map((c) => dist2(v, c))); if (d > bestD) { bestD = d; best = i; } });
    centers.push(vectors[best].slice());
  }
  let labels = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = vectors.map((v) => { let b = 0; centers.forEach((c, ci) => { if (dist2(v, c) < dist2(v, centers[b])) b = ci; }); return b; });
    const changed = next.some((l, i) => l !== labels[i]);
    labels = next;
    centers.forEach((c, ci) => {
      const members = vectors.filter((_, i) => labels[i] === ci);
      if (members.length) for (let j = 0; j < c.length; j++) c[j] = members.reduce((s, m) => s + m[j], 0) / members.length;
    });
    if (!changed && it > 0) break;
  }
  return labels;
}

export function silhouette(vectors: number[][], labels: number[]): number {
  const n = vectors.length;
  const ks = [...new Set(labels)];
  if (ks.length < 2) return -1;
  let total = 0;
  for (let i = 0; i < n; i++) {
    const meanTo = (k: number) => {
      const others = vectors.filter((_, j) => j !== i && labels[j] === k);
      return others.length ? others.reduce((s, v) => s + Math.sqrt(dist2(v, vectors[i])), 0) / others.length : 0;
    };
    if (labels.filter((l) => l === labels[i]).length === 1) continue; // singleton: s = 0
    const a = meanTo(labels[i]);
    const b = Math.min(...ks.filter((k) => k !== labels[i]).map(meanTo));
    total += b === 0 && a === 0 ? 0 : (b - a) / Math.max(a, b);
  }
  return total / n;
}

/** Choose k in 2..min(6, n-1) by silhouette; fewer than 3 items -> one cluster. */
export function assignClusters(vectors: number[][]): number[] {
  const n = vectors.length;
  if (n < 3) return new Array(n).fill(0);
  let best = new Array(n).fill(0), bestS = -Infinity;
  for (let k = 2; k <= Math.min(6, n - 1); k++) {
    const labels = kmeans(vectors, k);
    const s = silhouette(vectors, labels);
    if (s > bestS + 1e-9) { bestS = s; best = labels; }
  }
  return best;
}
