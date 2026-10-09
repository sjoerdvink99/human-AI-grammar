// Shared deterministic text / vector utilities used by the tools.

const STOP = new Set(('a an the and or but if of to in on for with at by from as is are was were be been being this that these those it its ' +
  'we our you your they their he she his her them i me my not no so than then there here into over under about also can could ' +
  'would should may might will shall do does did done has have had which who whom what when where why how all any both each few more most ' +
  'other some such only own same very just using use used based new paper propose proposed show results approach method methods study').split(/\s+/));

export function tokenize(text) {
  return String(text).toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/).filter((w) => w.length > 2 && !STOP.has(w)).map(stem);
}

// very light stemmer: strip common English suffixes
export function stem(w) {
  return w.replace(/(ations?|ings?|ies|ied|ness|ments?|ers?|ed|es|s)$/, (m) => (w.length - m.length >= 4 ? '' : m));
}

export function cosine(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

function fnv(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Hashing-trick bag-of-words vector (used only as embedding fallback). */
export function hashingVector(text, dim = 512) {
  const v = new Array(dim).fill(0);
  for (const t of tokenize(text)) { const h = fnv(t); v[h % dim] += (h & 1 ? 1 : -1); }
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

/** TF-IDF vectors (sparse Map term->weight) for a list of texts. */
export function tfidf(texts) {
  const toks = texts.map(tokenize);
  const df = new Map();
  toks.forEach((ts) => new Set(ts).forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
  const N = texts.length;
  return toks.map((ts) => {
    const tf = new Map();
    ts.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1));
    const v = new Map();
    let norm = 0;
    for (const [t, c] of tf) { const w = (1 + Math.log(c)) * Math.log(1 + N / df.get(t)); v.set(t, w); norm += w * w; }
    norm = Math.sqrt(norm) || 1;
    for (const [t, w] of v) v.set(t, w / norm);
    return v;
  });
}

export function sparseCosine(a, b) {
  let dot = 0;
  const [s, l] = a.size < b.size ? [a, b] : [b, a];
  for (const [t, w] of s) if (l.has(t)) dot += w * l.get(t);
  return dot;
}

/** Seeded PRNG (mulberry32) so tools are deterministic. */
export function rng(seed = 42) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic k-means (k-means++ init, cosine on unit vectors). */
export function kmeans(vectors, k, { iterations = 50, seed = 42 } = {}) {
  const n = vectors.length;
  k = Math.max(1, Math.min(k, n));
  const rand = rng(seed);
  const d = vectors[0].length;
  const dist = (a, b) => 1 - cosine(a, b);
  const centroids = [vectors[Math.floor(rand() * n)].slice()];
  while (centroids.length < k) {
    const ds = vectors.map((v) => Math.min(...centroids.map((c) => dist(v, c))) ** 2);
    const total = ds.reduce((s, x) => s + x, 0);
    let r = rand() * total, idx = 0;
    while (idx < n - 1 && (r -= ds[idx]) > 0) idx++;
    centroids.push(vectors[idx].slice());
  }
  let assign = new Array(n).fill(-1);
  for (let it = 0; it < iterations; it++) {
    const next = vectors.map((v) => {
      let best = 0, bd = Infinity;
      centroids.forEach((c, j) => { const dd = dist(v, c); if (dd < bd) { bd = dd; best = j; } });
      return best;
    });
    const changed = next.some((a, i) => a !== assign[i]);
    assign = next;
    for (let j = 0; j < k; j++) {
      const members = vectors.filter((_, i) => assign[i] === j);
      if (!members.length) continue;
      const c = new Array(d).fill(0);
      members.forEach((m) => m.forEach((x, i) => (c[i] += x)));
      const norm = Math.hypot(...c) || 1;
      centroids[j] = c.map((x) => x / norm);
    }
    if (!changed) break;
  }
  // drop empty clusters and renumber 0..k'-1 by size (largest first)
  const sizes = new Map();
  assign.forEach((a) => sizes.set(a, (sizes.get(a) || 0) + 1));
  const order = [...sizes.keys()].sort((a, b) => sizes.get(b) - sizes.get(a) || a - b);
  const remap = new Map(order.map((old, i) => [old, i]));
  return { assign: assign.map((a) => remap.get(a)), centroids: order.map((o) => centroids[o]) };
}

/** Project dense vectors to 2-D with PCA (power iteration). Returns [[x,y]] scaled to [-1,1]. */
export function pca2(vectors) {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [[0, 0]];
  const d = vectors[0].length;
  const mean = new Array(d).fill(0);
  vectors.forEach((v) => v.forEach((x, i) => (mean[i] += x / n)));
  const X = vectors.map((v) => v.map((x, i) => x - mean[i]));
  const comps = [];
  const rand = rng(7);
  for (let c = 0; c < 2; c++) {
    let w = Array.from({ length: d }, () => rand() - 0.5);
    for (let it = 0; it < 100; it++) {
      const proj = X.map((row) => row.reduce((s, x, i) => s + x * w[i], 0));
      const nw = new Array(d).fill(0);
      X.forEach((row, r) => row.forEach((x, i) => (nw[i] += x * proj[r])));
      comps.forEach((p) => { const dot = nw.reduce((s, x, i) => s + x * p[i], 0); p.forEach((x, i) => (nw[i] -= dot * x)); });
      const norm = Math.hypot(...nw) || 1;
      w = nw.map((x) => x / norm);
    }
    comps.push(w);
  }
  const pts = X.map((row) => comps.map((p) => row.reduce((s, x, i) => s + x * p[i], 0)));
  for (let c = 0; c < 2; c++) {
    const m = Math.max(...pts.map((p) => Math.abs(p[c]))) || 1;
    pts.forEach((p) => (p[c] /= m));
  }
  return pts;
}

/** Split a document into passages of roughly maxLen characters on paragraph/sentence boundaries. */
export function chunk(text, maxLen = 700) {
  const paras = String(text).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const out = [];
  for (const p of paras) {
    if (p.length <= maxLen) { out.push(p); continue; }
    const sents = p.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [p];
    let cur = '';
    for (const s of sents) {
      if ((cur + s).length > maxLen && cur) { out.push(cur.trim()); cur = ''; }
      cur += s;
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return out;
}
