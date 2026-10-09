// Deterministic tools (tool_1 … tool_5) and the locally trained model_3.
// Pure functions over plain arrays so they are easy to test.

export function rng(seed = 42) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const norm = a => Math.sqrt(dot(a, a)) || 1;
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dist2 = (a, b) => a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0);
export const clip01 = v => v.map(x => Math.min(1, Math.max(0, x)));

// ---------- tool_1 translate: numeric* → spatial* (PCA, refit-free projection for later points) ----------
export function fitPCA(X, nComp = 2) {
  const D = X[0].length, n = X.length;
  const mean = Array(D).fill(0);
  X.forEach(x => x.forEach((v, i) => (mean[i] += v / n)));
  const C = Array.from({ length: D }, () => Array(D).fill(0));
  X.forEach(x => { const c = sub(x, mean); for (let i = 0; i < D; i++) for (let j = 0; j < D; j++) C[i][j] += c[i] * c[j] / Math.max(1, n - 1); });
  const comps = [];
  const r = rng(7);
  for (let k = 0; k < nComp; k++) {
    let v = Array.from({ length: D }, () => r() - 0.5);
    for (let it = 0; it < 300; it++) {
      let w = C.map(row => dot(row, v));
      comps.forEach(c => { const p = dot(w, c); w = w.map((x, i) => x - p * c[i]); });
      const nw = norm(w); v = w.map(x => x / nw);
    }
    // deterministic sign: largest-magnitude loading positive
    const m = v.reduce((bi, x, i) => (Math.abs(x) > Math.abs(v[bi]) ? i : bi), 0);
    if (v[m] < 0) v = v.map(x => -x);
    comps.push(v);
  }
  return { mean, comps };
}
export const projectPCA = (pca, X) => X.map(x => { const c = sub(x, pca.mean); return pca.comps.map(p => dot(c, p)); });

// ---------- tool_3 assign: numeric* → categorical* (k-means++) ----------
export function kmeans(X, k = 6, seed = 1, iters = 100) {
  k = Math.max(1, Math.min(k, X.length));
  const r = rng(seed);
  const C = [X[Math.floor(r() * X.length)].slice()];
  while (C.length < k) {
    const d = X.map(x => Math.min(...C.map(c => dist2(x, c))));
    const tot = d.reduce((a, b) => a + b, 0);
    let t = r() * tot, i = 0;
    while (i < d.length - 1 && (t -= d[i]) > 0) i++;
    C.push(X[i].slice());
  }
  let labels = X.map(() => 0);
  for (let it = 0; it < iters; it++) {
    const next = X.map(x => C.reduce((bi, c, j) => (dist2(x, c) < dist2(x, C[bi]) ? j : bi), 0));
    const changed = next.some((l, i) => l !== labels[i]);
    labels = next;
    for (let j = 0; j < k; j++) {
      const mem = X.filter((_, i) => labels[i] === j);
      if (mem.length) C[j] = mem[0].map((_, d) => mem.reduce((s, m) => s + m[d], 0) / mem.length);
    }
    if (!changed && it > 0) break;
  }
  return { labels, centroids: C };
}

// ---------- model_3 train: numeric* → numeric* (sparse autoencoder; decoder rows = feature directions) ----------
export function trainSAE(X, { k = 12, l1 = 0.01, epochs = 1500, lr = 0.01, seed = 3 } = {}) {
  const D = X[0].length, n = X.length, r = rng(seed);
  const bd = X[0].map((_, d) => X.reduce((s, x) => s + x[d], 0) / n); // decoder bias = data mean
  // init decoder from k-means centroids around the mean (avoids dead features on small data)
  const km = kmeans(X, k, seed);
  let Wd = Array.from({ length: k }, (_, j) => { const c = km.centroids[j] ? sub(km.centroids[j], bd) : bd.map(() => r() - 0.5); const nn = norm(c); return c.map(v => v / nn); });
  while (Wd.length < k) Wd.push(Array.from({ length: D }, () => r() - 0.5));
  let We = Wd.map(row => row.slice()), be = Array(k).fill(0);
  const P = [We, Wd], M = P.map(W => W.map(row => row.map(() => 0))), V = P.map(W => W.map(row => row.map(() => 0)));
  let mbe = Array(k).fill(0), vbe = Array(k).fill(0);
  const b1 = 0.9, b2 = 0.999, eps = 1e-8;
  for (let ep = 1; ep <= epochs; ep++) {
    const gWe = We.map(row => row.map(() => 0)), gWd = Wd.map(row => row.map(() => 0)), gbe = Array(k).fill(0);
    for (const x of X) {
      const xc = sub(x, bd);
      const pre = We.map((w, j) => dot(w, xc) + be[j]);
      const h = pre.map(v => Math.max(0, v));
      const xh = Array.from({ length: D }, (_, d) => h.reduce((s, hj, j) => s + hj * Wd[j][d], 0));
      const e = sub(xh, xc).map(v => (2 * v) / n);
      for (let j = 0; j < k; j++) {
        for (let d = 0; d < D; d++) gWd[j][d] += e[d] * h[j];
        if (pre[j] > 0) {
          const gh = dot(e, Wd[j]) + l1 / n;
          gbe[j] += gh;
          for (let d = 0; d < D; d++) gWe[j][d] += gh * xc[d];
        }
      }
    }
    [gWe, gWd].forEach((G, p) => G.forEach((row, j) => row.forEach((g, d) => {
      M[p][j][d] = b1 * M[p][j][d] + (1 - b1) * g; V[p][j][d] = b2 * V[p][j][d] + (1 - b2) * g * g;
      P[p][j][d] -= lr * (M[p][j][d] / (1 - b1 ** ep)) / (Math.sqrt(V[p][j][d] / (1 - b2 ** ep)) + eps);
    })));
    gbe.forEach((g, j) => { mbe[j] = b1 * mbe[j] + (1 - b1) * g; vbe[j] = b2 * vbe[j] + (1 - b2) * g * g; be[j] -= lr * (mbe[j] / (1 - b1 ** ep)) / (Math.sqrt(vbe[j] / (1 - b2 ** ep)) + eps); });
    Wd.forEach((row, j) => { const nn = norm(row); Wd[j] = row.map(v => v / nn); });
    P[1] = Wd;
  }
  return { We, be, Wd, bd };
}
export const encodeSAE = (sae, x) => sae.We.map((w, j) => Math.max(0, dot(w, sub(x, sae.bd)) + sae.be[j]));

// ---------- tool_4 match ----------
/** feature directions × corpus → top-activating texts per feature (r14) */
export function topTexts(sae, X, texts, n = 5) {
  const acts = X.map(x => encodeSAE(sae, x));
  return sae.Wd.map((_, j) => acts.map((a, i) => ({ i, a: a[j] })).filter(o => o.a > 0).sort((p, q) => q.a - p.a).slice(0, n).map(o => texts[o.i]));
}
/** selected embedding × features + labels → activation records (r16) */
export function matchFeatures(sae, labels, x) {
  return encodeSAE(sae, x).map((activation, feature) => ({ feature, label: labels[feature] || `feature ${feature}`, activation: +activation.toFixed(4) }));
}
/** region on the map × corpus coords → texts inside the region (r23) */
export function inRegion(coords, texts, { x0, y0, x1, y1 }) {
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)], [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  return texts.filter((_, i) => coords[i][0] >= ax && coords[i][0] <= bx && coords[i][1] >= ay && coords[i][1] <= by);
}

// ---------- tool_5 modify / interpolate ----------
/** steer: x + strength * Σ (target - current) * direction (r19) */
export function steer(sae, x, edits, strength = 1) {
  const cur = encodeSAE(sae, x);
  const y = x.slice();
  for (const { feature, target } of edits) {
    const delta = (target - cur[feature]) * strength;
    sae.Wd[feature].forEach((v, d) => (y[d] += delta * v));
  }
  return clip01(y);
}
/** n evenly spaced vectors strictly between a and b (r27) */
export function interpolate(a, b, n) {
  n = Math.max(1, Math.min(10, Math.round(n)));
  return Array.from({ length: n }, (_, i) => { const t = (i + 1) / (n + 1); return a.map((v, d) => v + t * (b[d] - v)); });
}

// ---------- tool_2 select: filter spec (r9) → selected texts (r10) ----------
export function filterTexts(texts, X, clusters, axes, spec = {}) {
  const kw = (spec.keyword || '').trim().toLowerCase();
  const ai = spec.axis ? axes.indexOf(spec.axis) : -1;
  const min = spec.min ?? 0, max = spec.max ?? 1;
  return texts.map((t, i) => i).filter(i =>
    (!kw || texts[i].toLowerCase().includes(kw)) &&
    (!spec.clusters?.length || spec.clusters.includes(clusters?.[i])) &&
    (ai < 0 || (X[i][ai] >= min && X[i][ai] <= max)));
}
