import { mulberry32, sqDist } from './vec';

function kmeansOnce(points: number[][], k: number, seed: number, iters = 100) {
  const rand = mulberry32(seed);
  // k-means++ initialisation
  const centroids: number[][] = [points[Math.floor(rand() * points.length)]];
  while (centroids.length < k) {
    const d = points.map((p) => Math.min(...centroids.map((c) => sqDist(p, c))));
    const total = d.reduce((a, b) => a + b, 0);
    if (total === 0) {
      centroids.push(points[Math.floor(rand() * points.length)]);
      continue;
    }
    let r = rand() * total;
    let idx = 0;
    while (idx < d.length - 1 && (r -= d[idx]) > 0) idx++;
    centroids.push(points[idx]);
  }
  let assign = new Array(points.length).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = points.map((p) => {
      let best = 0;
      let bd = Infinity;
      centroids.forEach((c, j) => {
        const dd = sqDist(p, c);
        if (dd < bd) {
          bd = dd;
          best = j;
        }
      });
      return best;
    });
    const changed = next.some((a, i) => a !== assign[i]);
    assign = next;
    for (let j = 0; j < k; j++) {
      const members = points.filter((_, i) => assign[i] === j);
      if (members.length) centroids[j] = members[0].map((_, d) => members.reduce((s, m) => s + m[d], 0) / members.length);
    }
    if (!changed && it > 0) break;
  }
  const inertia = points.reduce((s, p, i) => s + sqDist(p, centroids[assign[i]]), 0);
  return { assign, centroids, inertia };
}

export function kmeans(points: number[][], k: number, restarts = 8) {
  let best = kmeansOnce(points, k, 1);
  for (let s = 2; s <= restarts; s++) {
    const r = kmeansOnce(points, k, s);
    if (r.inertia < best.inertia) best = r;
  }
  return best;
}

export function silhouette(points: number[][], assign: number[]) {
  const k = Math.max(...assign) + 1;
  if (k < 2) return -1;
  let total = 0;
  points.forEach((p, i) => {
    const sums = new Array(k).fill(0);
    const counts = new Array(k).fill(0);
    points.forEach((q, j) => {
      if (i === j) return;
      sums[assign[j]] += Math.sqrt(sqDist(p, q));
      counts[assign[j]]++;
    });
    const own = assign[i];
    if (counts[own] === 0) return; // singleton → silhouette 0
    const a = sums[own] / counts[own];
    let b = Infinity;
    for (let c = 0; c < k; c++) if (c !== own && counts[c]) b = Math.min(b, sums[c] / counts[c]);
    total += b === Infinity ? 0 : (b - a) / Math.max(a, b);
  });
  return total / points.length;
}

/**
 * tool_3 assign: answer_embeddings + category_settings -> category_memberships.
 * With k = 'auto', chooses k in 2..8 by silhouette. Categories are renumbered by size (largest = 0).
 */
export function assignCategories(points: number[][], k: number | 'auto'): number[] {
  const n = points.length;
  if (n === 0) return [];
  if (n < 3) return points.map(() => 0);
  let assign: number[];
  if (k === 'auto') {
    let bestScore = -Infinity;
    assign = [];
    const distinct = new Set(points.map((p) => p.join(','))).size;
    for (let kk = 2; kk <= Math.min(8, n - 1, distinct); kk++) {
      const r = kmeans(points, kk);
      const s = silhouette(points, r.assign);
      if (s > bestScore) {
        bestScore = s;
        assign = r.assign;
      }
    }
    if (!assign.length) assign = points.map(() => 0);
  } else {
    assign = kmeans(points, Math.max(1, Math.min(k, n))).assign;
  }
  const sizes = new Map<number, number>();
  assign.forEach((a) => sizes.set(a, (sizes.get(a) ?? 0) + 1));
  const order = [...sizes.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  return assign.map((a) => order.indexOf(a));
}
