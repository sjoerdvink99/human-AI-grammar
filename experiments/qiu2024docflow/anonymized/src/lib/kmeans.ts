/** tool_3 assign: k-means with k-means++ seeding and a fixed seed for reproducibility. */
export function kmeans(vectors: number[][], k: number, seed = 42, iters = 50): number[] {
  const n = vectors.length;
  if (n === 0) return [];
  k = Math.max(1, Math.min(k, n));
  let s = seed;
  const rand = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
  const dist = (a: number[], b: number[]) => a.reduce((acc, x, i) => acc + (x - b[i]) ** 2, 0);

  const centers: number[][] = [vectors[Math.floor(rand() * n)].slice()];
  while (centers.length < k) {
    const d = vectors.map((v) => Math.min(...centers.map((c) => dist(v, c))));
    const total = d.reduce((a, b) => a + b, 0);
    if (total === 0) { centers.push(vectors[Math.floor(rand() * n)].slice()); continue; }
    let r = rand() * total, i = 0;
    while (r > d[i] && i < n - 1) r -= d[i++];
    centers.push(vectors[i].slice());
  }

  let assign = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = vectors.map((v) => {
      let best = 0, bd = Infinity;
      centers.forEach((c, j) => { const dd = dist(v, c); if (dd < bd) { bd = dd; best = j; } });
      return best;
    });
    const changed = next.some((a, i) => a !== assign[i]);
    assign = next;
    for (let j = 0; j < k; j++) {
      const members = vectors.filter((_, i) => assign[i] === j);
      if (members.length) centers[j] = members[0].map((_, d) => members.reduce((a, m) => a + m[d], 0) / members.length);
    }
    if (!changed && it > 0) break;
  }
  // relabel clusters by size (largest = 0) so labels are stable to read
  const sizes = Array.from({ length: k }, (_, j) => ({ j, n: assign.filter((a) => a === j).length })).sort((a, b) => b.n - a.n);
  const remap = new Map(sizes.map((s, idx) => [s.j, idx]));
  return assign.map((a) => remap.get(a)!);
}

/** default k for drill-down re-clustering (process 6 has no human-specified k) */
export const autoK = (n: number) => Math.max(2, Math.min(8, Math.round(Math.sqrt(n / 2))));
