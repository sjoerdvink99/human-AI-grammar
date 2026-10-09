// tool_3: clustering algorithm — seeded k-means++ with silhouette-based choice of k when k is not given.
import { dot } from './vectorize.js';

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

const dist = (a: Float32Array, b: Float32Array) => Math.max(0, 1 - dot(a, b)); // cosine distance

function centroid(vs: Float32Array[], dim: number): Float32Array {
  const c = new Float32Array(dim);
  for (const v of vs) for (let i = 0; i < dim; i++) c[i] += v[i];
  let n = 0;
  for (let i = 0; i < dim; i++) n += c[i] * c[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < dim; i++) c[i] /= n;
  return c;
}

export function kmeans(vs: Float32Array[], k: number, seed = 42, iters = 50): number[] {
  const n = vs.length;
  if (n === 0) return [];
  k = Math.max(1, Math.min(k, n));
  const rand = rng(seed);
  const dim = vs[0].length;
  const cents: Float32Array[] = [vs[Math.floor(rand() * n)]];
  while (cents.length < k) {
    const d2 = vs.map((v) => Math.min(...cents.map((c) => dist(v, c))) ** 2);
    const total = d2.reduce((a, b) => a + b, 0);
    if (total === 0) break;
    let r = rand() * total;
    let idx = 0;
    while (r > d2[idx] && idx < n - 1) r -= d2[idx++];
    cents.push(vs[idx]);
  }
  let assign = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = vs.map((v) => {
      let best = 0, bd = Infinity;
      cents.forEach((c, j) => { const d = dist(v, c); if (d < bd) { bd = d; best = j; } });
      return best;
    });
    const changed = next.some((a, i) => a !== assign[i]);
    assign = next;
    for (let j = 0; j < cents.length; j++) {
      const members = vs.filter((_, i) => assign[i] === j);
      if (members.length) cents[j] = centroid(members, dim);
    }
    if (!changed && it > 0) break;
  }
  // relabel so categories are numbered by size (largest first), dropping empty ones
  const counts = new Map<number, number>();
  assign.forEach((a) => counts.set(a, (counts.get(a) ?? 0) + 1));
  const order = [...counts.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
  return assign.map((a) => order.indexOf(a));
}

export function silhouette(vs: Float32Array[], assign: number[]): number {
  const k = Math.max(...assign) + 1;
  if (k < 2) return -1;
  let total = 0;
  vs.forEach((v, i) => {
    const sums = new Array(k).fill(0), cnt = new Array(k).fill(0);
    vs.forEach((w, j) => { if (i !== j) { sums[assign[j]] += dist(v, w); cnt[assign[j]]++; } });
    const a = cnt[assign[i]] ? sums[assign[i]] / cnt[assign[i]] : 0;
    let b = Infinity;
    for (let c = 0; c < k; c++) if (c !== assign[i] && cnt[c]) b = Math.min(b, sums[c] / cnt[c]);
    total += b === Infinity ? 0 : (b - a) / Math.max(a, b || 1e-9);
  });
  return total / vs.length;
}

/** Cluster with a given k, or choose k in [2, 8] by silhouette when k is null. */
export function cluster(vs: Float32Array[], k: number | null): number[] {
  if (vs.length <= 2) return vs.map(() => 0);
  if (k) return kmeans(vs, k);
  // cap k so that small answer sets are not split into many tiny groups
  const maxK = Math.min(8, vs.length - 1, Math.max(2, Math.round(Math.sqrt(vs.length / 2)) + 1));
  let best: number[] = kmeans(vs, 2), bestS = -Infinity;
  for (let kk = 2; kk <= maxK; kk++) {
    const a = kmeans(vs, kk);
    const s = silhouette(vs, a);
    if (s > bestS + 0.01) { bestS = s; best = a; }
  }
  return best;
}
