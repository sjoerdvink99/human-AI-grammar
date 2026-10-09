// Deterministic numeric helpers used by the tool steps.

export function seededRandom(seed = 42) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

export const dist2 = (a: number[], b: number[]) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);

export function normalize(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / n);
}

/** k-means with k-means++ initialisation; returns a cluster index per point. */
export function kmeans(points: number[][], k: number, seed = 1, iters = 100): number[] {
  const n = points.length;
  k = Math.max(1, Math.min(k, n));
  const rnd = seededRandom(seed);
  const centers: number[][] = [points[Math.floor(rnd() * n)].slice()];
  while (centers.length < k) {
    const d = points.map((p) => Math.min(...centers.map((c) => dist2(p, c))));
    const total = d.reduce((a, b) => a + b, 0);
    let r = rnd() * total;
    let idx = 0;
    for (; idx < n - 1 && r > d[idx]; idx++) r -= d[idx];
    centers.push(points[idx].slice());
  }
  let assign = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = points.map((p) => {
      let best = 0;
      for (let c = 1; c < k; c++) if (dist2(p, centers[c]) < dist2(p, centers[best])) best = c;
      return best;
    });
    const changed = next.some((v, i) => v !== assign[i]);
    assign = next;
    for (let c = 0; c < k; c++) {
      const members = points.filter((_, i) => assign[i] === c);
      if (members.length) centers[c] = members[0].map((_, j) => members.reduce((s, m) => s + m[j], 0) / members.length);
    }
    if (!changed && it > 0) break;
  }
  // Relabel clusters 0..m-1 by order of first appearance, dropping empty ones.
  const map = new Map<number, number>();
  return assign.map((c) => {
    if (!map.has(c)) map.set(c, map.size);
    return map.get(c)!;
  });
}

/** Andrew's monotone chain convex hull. */
export function convexHull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: [number, number][] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/** Sequential colour from light (low error) to dark red (high error). */
export function errorColor(t: number): string {
  t = Math.max(0, Math.min(1, t));
  const a = [226, 232, 240];
  const b = [185, 28, 28];
  const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
