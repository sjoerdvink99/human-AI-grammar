// Deterministic tool steps of process 1 after retrieval:
// tool compose (joint_embeddings), tool translate (image_layout), tool assign (image_clusters),
// tool extract (candidate_keywords + keyword_importance), tool match (recommended_keywords + keyword_cluster_links).
import { UMAP } from 'umap-js';
import type { Cluster, ImageItem, Keyword, Point } from '../shared/types.js';
import { mulberry32 } from './random.js';

// ---------- vector helpers ----------
export function center(v: number[], mean: number[]) {
  return mean.length === v.length ? v.map((x, i) => x - mean[i]) : v.slice();
}
export function normalize(v: number[]) {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}
export function dot(a: number[], b: number[]) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}
export function cosine(a: number[], b: number[], mean: number[] = []) {
  return dot(normalize(center(a, mean)), normalize(center(b, mean)));
}

// ---------- tool compose: joint_embeddings ----------
export function composeJoint(imageFeature: number[], promptFeature: number[], mean: number[]) {
  const a = normalize(center(imageFeature, mean));
  const b = normalize(center(promptFeature, mean));
  return [...a, ...b].map((x) => x / Math.SQRT2);
}

// ---------- tool translate: image_layout ----------
export function layout(ids: string[], vectors: number[][], seed = 7): Point[] {
  const n = vectors.length;
  let coords: number[][];
  if (n >= 6) {
    const umap = new UMAP({ nComponents: 2, nNeighbors: Math.min(12, n - 1), minDist: 0.15, random: mulberry32(seed) });
    coords = umap.fit(vectors);
  } else {
    coords = pca2(vectors);
  }
  const xs = coords.map((c) => c[0]);
  const ys = coords.map((c) => c[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return ids.map((id, i) => ({
    id,
    x: (coords[i][0] - x0) / (x1 - x0 || 1),
    y: (coords[i][1] - y0) / (y1 - y0 || 1),
  }));
}

function pca2(vs: number[][]): number[][] {
  const d = vs[0]?.length ?? 0;
  const mean = new Array(d).fill(0);
  vs.forEach((v) => v.forEach((x, i) => (mean[i] += x / vs.length)));
  const X = vs.map((v) => v.map((x, i) => x - mean[i]));
  const comps: number[][] = [];
  const rand = mulberry32(3);
  for (let c = 0; c < 2; c++) {
    let w = new Array(d).fill(0).map(() => rand() - 0.5);
    for (let it = 0; it < 50; it++) {
      const next = new Array(d).fill(0);
      for (const x of X) {
        const p = dot(x, w);
        x.forEach((xi, i) => (next[i] += p * xi));
      }
      for (const prev of comps) {
        const p = dot(next, prev);
        prev.forEach((pi, i) => (next[i] -= p * pi));
      }
      w = normalize(next);
    }
    comps.push(w);
  }
  return X.map((x) => comps.map((w) => dot(x, w)));
}

// ---------- tool assign: image_clusters ----------
export function kmeans(vectors: number[][], k: number, seed = 11): number[] {
  const n = vectors.length;
  k = Math.max(1, Math.min(k, n));
  const rand = mulberry32(seed);
  const dist = (a: number[], b: number[]) => a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);
  // k-means++ init
  const cents: number[][] = [vectors[Math.floor(rand() * n)].slice()];
  while (cents.length < k) {
    const d = vectors.map((v) => Math.min(...cents.map((c) => dist(v, c))));
    const total = d.reduce((a, b) => a + b, 0);
    let r = rand() * total;
    let idx = 0;
    while (idx < n - 1 && (r -= d[idx]) > 0) idx++;
    cents.push(vectors[idx].slice());
  }
  let assign = new Array(n).fill(0);
  for (let it = 0; it < 100; it++) {
    const next = vectors.map((v) => {
      let best = 0;
      let bd = Infinity;
      cents.forEach((c, j) => {
        const dd = dist(v, c);
        if (dd < bd) { bd = dd; best = j; }
      });
      return best;
    });
    const changed = next.some((a, i) => a !== assign[i]);
    assign = next;
    for (let j = 0; j < k; j++) {
      const mem = vectors.filter((_, i) => assign[i] === j);
      if (mem.length) cents[j] = mem[0].map((_, d) => mem.reduce((s, m) => s + m[d], 0) / mem.length);
    }
    if (!changed && it > 0) break;
  }
  // relabel to remove empty clusters
  const used = [...new Set(assign)].sort((a, b) => a - b);
  return assign.map((a) => used.indexOf(a));
}

export function assignClusters(ids: string[], vectors: number[][], points: Point[], k: number): Cluster[] {
  const labels = kmeans(vectors, k);
  const byId = new Map(points.map((p) => [p.id, p]));
  const out: Cluster[] = [];
  labels.forEach((l, i) => {
    out[l] ??= { id: l, imageIds: [], centroid: { x: 0, y: 0 }, keywords: [] };
    out[l].imageIds.push(ids[i]);
  });
  for (const c of out) {
    const ps = c.imageIds.map((id) => byId.get(id)!);
    c.centroid = { x: ps.reduce((s, p) => s + p.x, 0) / ps.length, y: ps.reduce((s, p) => s + p.y, 0) / ps.length };
  }
  return out;
}

// ---------- tool extract: candidate_keywords + keyword_importance ----------
const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'with', 'in', 'on', 'by', 'at', 'to', 'for', 'is']);

/** Splits a prompt into comma-separated modifier phrases (the keyword unit). */
export function promptPhrases(prompt: string): string[] {
  return prompt
    .toLowerCase()
    .split(/[,;|.()]+/)
    .map((p) => p.replace(/[^a-z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 1 && p.split(' ').length <= 4 && !STOP.has(p));
}

export function extractKeywords(prompt: string, retrieved: ImageItem[]): Keyword[] {
  const own = new Set(promptPhrases(prompt));
  const ownText = prompt.toLowerCase();
  const weights = retrieved.map((r) => Math.max(0.01, r.similarity ?? 0));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const stats = new Map<string, { w: number; count: number }>();
  retrieved.forEach((r, i) => {
    for (const ph of new Set(promptPhrases(r.prompt))) {
      if (own.has(ph) || ownText.includes(ph)) continue;
      const s = stats.get(ph) ?? { w: 0, count: 0 };
      s.w += weights[i];
      s.count += 1;
      stats.set(ph, s);
    }
  });
  return [...stats.entries()]
    .filter(([, s]) => s.count >= 2)
    .map(([text, s]) => ({ text, importance: s.w / total, count: s.count, clusterIds: [] as number[] }))
    .sort((a, b) => b.importance - a.importance);
}

// ---------- tool match: recommended_keywords + keyword_cluster_links ----------
export function linkKeywords(candidates: Keyword[], clusters: Cluster[], retrieved: ImageItem[], max = 30) {
  const phrasesById = new Map(retrieved.map((r) => [r.id, new Set(promptPhrases(r.prompt))]));
  const n = retrieved.length || 1;
  const recommended = candidates.slice(0, max).map((k) => ({ ...k, clusterIds: [] as number[] }));
  const scores = clusters.map((c) => {
    const mem = c.imageIds.filter((id) => phrasesById.has(id));
    return recommended.map((k) => {
      const inC = mem.filter((id) => phrasesById.get(id)!.has(k.text)).length;
      const lift = mem.length ? inC / mem.length / (k.count / n) : 0;
      return { k, inC, frac: mem.length ? inC / mem.length : 0, score: inC >= 1 ? lift * Math.sqrt(inC) * k.importance : 0 };
    });
  });
  // A keyword labels the cluster where it is most distinctive, so labels differ between clusters.
  const bestCluster = recommended.map((_, ki) =>
    scores.reduce((best, s, ci) => (s[ki].score > scores[best][ki].score ? ci : best), 0));
  clusters.forEach((c, ci) => {
    const scored = scores[ci];
    for (const s of scored) if (s.frac >= 0.25 && s.inC >= 1) s.k.clusterIds.push(c.id);
    const ranked = scored.map((s, ki) => ({ ...s, ki })).filter((s) => s.score > 0).sort((a, b) => b.score - a.score);
    const own = ranked.filter((s) => bestCluster[s.ki] === ci);
    c.keywords = (own.length ? own : ranked).slice(0, 3).map((s) => s.k.text);
    for (const t of c.keywords) {
      const k = recommended.find((r) => r.text === t)!;
      if (!k.clusterIds.includes(c.id)) k.clusterIds.push(c.id);
    }
  });
  return { recommended, clusters };
}
