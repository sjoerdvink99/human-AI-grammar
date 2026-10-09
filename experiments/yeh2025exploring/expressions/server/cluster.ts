// tool_3 assign: k-means (k-means++ init, cosine on unit vectors) -> cluster id per sentence.
import { dot, normalize, rng } from './vec.ts';

export function kmeans(vs: number[][], k: number, iters = 50, seed = 3): number[] {
  const n = vs.length;
  k = Math.max(1, Math.min(k, n));
  const rand = rng(seed);
  const centroids: number[][] = [vs[Math.floor(rand() * n)]];
  while (centroids.length < k) {
    const d = vs.map((v) => Math.min(...centroids.map((c) => 1 - dot(v, c))) ** 2);
    const total = d.reduce((a, b) => a + b, 0);
    let r = rand() * total, i = 0;
    while (i < n - 1 && (r -= d[i]) > 0) i++;
    centroids.push(vs[i]);
  }
  let assign = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = vs.map((v) => {
      let best = 0, bs = -Infinity;
      centroids.forEach((c, j) => { const s = dot(v, c); if (s > bs) { bs = s; best = j; } });
      return best;
    });
    const changed = next.some((a, i) => a !== assign[i]);
    assign = next;
    for (let j = 0; j < k; j++) {
      const members = vs.filter((_, i) => assign[i] === j);
      if (members.length === 0) continue;
      const sum = new Array(vs[0].length).fill(0);
      for (const m of members) for (let d = 0; d < m.length; d++) sum[d] += m[d];
      centroids[j] = normalize(sum);
    }
    if (!changed && it > 0) break;
  }
  return assign;
}
