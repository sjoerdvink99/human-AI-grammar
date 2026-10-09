/** Deterministic tools: tool_1 (clustering/projection), tool_2 (data utilities), tool_3 (training). */

export type Vec = number[];

export const dot = (a: Vec, b: Vec) => a.reduce((s, x, i) => s + x * b[i], 0);
export const norm = (a: Vec) => Math.sqrt(dot(a, a));
export const sub = (a: Vec, b: Vec) => a.map((x, i) => x - b[i]);
export const cosine = (a: Vec, b: Vec) => dot(a, b) / ((norm(a) || 1) * (norm(b) || 1));

/** seeded PRNG so tools stay deterministic */
export function rng(seed = 42) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- tool_3 compose
/** r25 → r26: mean of vectors */
export function meanVector(vs: Vec[]): Vec {
  if (!vs.length) return [];
  const m = new Array(vs[0].length).fill(0);
  for (const v of vs) v.forEach((x, i) => (m[i] += x / vs.length));
  return m;
}

// ---------------------------------------------------------------- tool_1 assign (r6)
export function kmeans(vs: Vec[], k: number, seed = 1): number[] {
  const n = vs.length;
  if (n === 0) return [];
  k = Math.max(1, Math.min(k, n));
  const rand = rng(seed);
  // k-means++ init
  const centers: Vec[] = [vs[Math.floor(rand() * n)]];
  while (centers.length < k) {
    const d = vs.map((v) => Math.min(...centers.map((c) => sqDist(v, c))));
    const total = d.reduce((a, b) => a + b, 0);
    let r = rand() * total;
    let idx = 0;
    for (; idx < n - 1 && r > d[idx]; idx++) r -= d[idx];
    centers.push(vs[idx]);
  }
  let assign = new Array(n).fill(0);
  for (let it = 0; it < 50; it++) {
    const next = vs.map((v) => argmin(centers.map((c) => sqDist(v, c))));
    const changed = next.some((a, i) => a !== assign[i]);
    assign = next;
    for (let c = 0; c < k; c++) {
      const members = vs.filter((_, i) => assign[i] === c);
      if (members.length) centers[c] = meanVector(members);
    }
    if (!changed && it > 0) break;
  }
  return assign;
}
const sqDist = (a: Vec, b: Vec) => a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);
const argmin = (a: number[]) => a.reduce((bi, x, i) => (x < a[bi] ? i : bi), 0);

// ---------------------------------------------------------------- tool_1 translate (r7 coordinates)
/** PCA to two dimensions via power iteration with deflation. */
export function pca2(vs: Vec[]): [number, number][] {
  if (vs.length === 0) return [];
  const mu = meanVector(vs);
  const X = vs.map((v) => sub(v, mu));
  const d = mu.length;
  const comps: Vec[] = [];
  const rand = rng(7);
  for (let c = 0; c < 2; c++) {
    let w = Array.from({ length: d }, () => rand() - 0.5);
    for (let it = 0; it < 200; it++) {
      const next = new Array(d).fill(0);
      for (const x of X) {
        const p = dot(x, w);
        x.forEach((xi, i) => (next[i] += p * xi));
      }
      for (const prev of comps) {
        const p = dot(next, prev);
        prev.forEach((pi, i) => (next[i] -= p * pi));
      }
      const nn = norm(next) || 1;
      w = next.map((x) => x / nn);
    }
    comps.push(w);
  }
  return X.map((x) => [dot(x, comps[0]), dot(x, comps[1])]);
}

// ---------------------------------------------------------------- tool_2 select (r11)
/** Diverse sample by farthest-point sampling (cosine distance). */
export function farthestPointSample(ids: string[], vs: Vec[], k: number, seed = 3): string[] {
  if (!ids.length) return [];
  const rand = rng(seed);
  const chosen = [Math.floor(rand() * ids.length)];
  const dist = vs.map((v) => 1 - cosine(v, vs[chosen[0]]));
  while (chosen.length < Math.min(k, ids.length)) {
    const i = dist.reduce((bi, x, j) => (x > dist[bi] ? j : bi), 0);
    chosen.push(i);
    vs.forEach((v, j) => (dist[j] = Math.min(dist[j], 1 - cosine(v, vs[i]))));
  }
  return chosen.map((i) => ids[i]);
}

// ---------------------------------------------------------------- tool_2 match (r13)
export function nearest(query: Vec, ids: string[], vs: Vec[], k: number): { id: string; sim: number }[] {
  return ids
    .map((id, i) => ({ id, sim: cosine(query, vs[i]) }))
    .sort((a, b) => b.sim - a.sim)
    .slice(0, k);
}

// ---------------------------------------------------------------- tool_2 translate (r18 → r19)
export function histogram(values: number[], bins = 10): { x0: number; x1: number; count: number }[] {
  const out = Array.from({ length: bins }, (_, i) => ({ x0: i / bins, x1: (i + 1) / bins, count: 0 }));
  for (const v of values) out[Math.min(bins - 1, Math.max(0, Math.floor(v * bins)))].count++;
  return out;
}

// ---------------------------------------------------------------- tool_2 select (r20 → r21, r22)
export function selectCandidates(
  relevance: Record<string, number>,
  t: { posMin: number; negMax: number; maxPerGroup: number },
): { positives: string[]; negatives: string[] } {
  const entries = Object.entries(relevance);
  const positives = entries.filter(([, s]) => s >= t.posMin).sort((a, b) => b[1] - a[1]).slice(0, t.maxPerGroup).map(([id]) => id);
  // negatives: the hardest ones first (highest score still below negMax)
  const negatives = entries.filter(([, s]) => s <= t.negMax).sort((a, b) => b[1] - a[1]).slice(0, t.maxPerGroup).map(([id]) => id);
  return { positives, negatives };
}

// ---------------------------------------------------------------- tool_3 expand (r23, r24 → r27, r28)
/** Expand the selections into a labelled training set with a stratified held-out split. */
export function expandTrainingSet(positives: string[], negatives: string[], testFraction = 0.25, seed = 11) {
  const rand = rng(seed);
  const shuffle = <T,>(a: T[]) => a.map((x) => [rand(), x] as const).sort((p, q) => p[0] - q[0]).map(([, x]) => x);
  const rows: { cropId: string; label: number; split: "train" | "test" }[] = [];
  for (const [ids, label] of [[positives, 1], [negatives, 0]] as const) {
    const s = shuffle([...ids]);
    const nTest = s.length >= 3 ? Math.max(1, Math.round(s.length * testFraction)) : 0;
    s.forEach((cropId, i) => rows.push({ cropId, label, split: i < nTest ? "test" : "train" }));
  }
  return rows;
}

// ---------------------------------------------------------------- tool_3 train (→ r29, r30)
/**
 * L2-regularised logistic regression. Weights start at, and are pulled toward, the
 * direction of the text prior r26 (relative to the image mean), so phrases matter
 * when there are few examples.
 */
export function trainLogistic(
  X: Vec[],
  y: number[],
  prior: Vec,
  center: Vec,
  opts = { lr: 0.5, epochs: 400, lambda: 0.05, priorScale: 4 },
): { weights: Vec; bias: number } {
  const d = center.length;
  const pd = prior.length === d ? sub(prior, center) : new Array(d).fill(0);
  const pn = norm(pd) || 1;
  const w0 = pd.map((x) => (x / pn) * opts.priorScale);
  let w = [...w0];
  let b = 0;
  const Xc = X.map((x) => sub(x, center));
  const n = Math.max(1, Xc.length);
  for (let e = 0; e < opts.epochs; e++) {
    const gw = new Array(d).fill(0);
    let gb = 0;
    Xc.forEach((x, i) => {
      const err = sigmoid(dot(w, x) + b) - y[i];
      x.forEach((xi, j) => (gw[j] += (err * xi) / n));
      gb += err / n;
    });
    w = w.map((wj, j) => wj - opts.lr * (gw[j] + opts.lambda * (wj - w0[j])));
    b -= opts.lr * gb;
  }
  // fold centring into the bias so r29/r30 apply to raw embeddings
  return { weights: w, bias: b - dot(w, center) };
}
export const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
export const predict = (w: Vec, b: number, x: Vec) => sigmoid(dot(w, x) + b);

// ---------------------------------------------------------------- tool_3 evaluate (→ r31)
export function evaluateClassifier(probs: number[], y: number[]): { name: string; value: number }[] {
  let tp = 0, fp = 0, tn = 0, fn = 0;
  probs.forEach((p, i) => {
    const yhat = p >= 0.5 ? 1 : 0;
    if (yhat && y[i]) tp++;
    else if (yhat && !y[i]) fp++;
    else if (!yhat && !y[i]) tn++;
    else fn++;
  });
  const n = probs.length || 1;
  const precision = tp + fp ? tp / (tp + fp) : 0;
  const recall = tp + fn ? tp / (tp + fn) : 0;
  const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
  return [
    { name: "accuracy", value: (tp + tn) / n },
    { name: "precision", value: precision },
    { name: "recall", value: recall },
    { name: "F1", value: f1 },
    { name: "AUC", value: auc(probs, y) },
  ];
}
export function auc(probs: number[], y: number[]): number {
  const pos = probs.filter((_, i) => y[i] === 1);
  const neg = probs.filter((_, i) => y[i] === 0);
  if (!pos.length || !neg.length) return 0;
  let s = 0;
  for (const p of pos) for (const q of neg) s += p > q ? 1 : p === q ? 0.5 : 0;
  return s / (pos.length * neg.length);
}
