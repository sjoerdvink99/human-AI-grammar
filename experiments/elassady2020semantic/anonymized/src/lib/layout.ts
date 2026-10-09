import type { Doc, LayoutMode, Point } from './types';

/** Deterministic pseudo-random in [0,1) from a string. */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}

function normalise(v: number[]): number[] {
  const min = Math.min(...v);
  const max = Math.max(...v);
  return v.map((x) => (max > min ? (x - min) / (max - min) : 0.5));
}

function topComponents(X: number[][], k: number): number[][] {
  const d = X[0]?.length ?? 0;
  const n = X.length;
  const mean = Array.from({ length: d }, (_, j) => X.reduce((s, r) => s + r[j], 0) / Math.max(n, 1));
  const C = X.map((r) => r.map((x, j) => x - mean[j]));
  const cov = Array.from({ length: d }, (_, a) =>
    Array.from({ length: d }, (_, b) => C.reduce((s, r) => s + r[a] * r[b], 0) / Math.max(n - 1, 1)),
  );
  const comps: number[][] = [];
  for (let c = 0; c < k; c++) {
    let v = Array.from({ length: d }, (_, j) => 1 + j * 0.37 + c);
    for (let it = 0; it < 200; it++) {
      let w = cov.map((row) => row.reduce((s, x, j) => s + x * v[j], 0));
      for (const p of comps) {
        const dot = w.reduce((s, x, j) => s + x * p[j], 0);
        w = w.map((x, j) => x - dot * p[j]);
      }
      const nrm = Math.sqrt(w.reduce((s, x) => s + x * x, 0)) || 1;
      v = w.map((x) => x / nrm);
    }
    comps.push(v);
  }
  return comps.map((p) => C.map((r) => r.reduce((s, x, j) => s + x * p[j], 0)));
}

/**
 * [tool_3 translate] r5_2 → r7_1: 2D positions by PCA of the weighted concept matrix.
 * A small deterministic jitter separates documents with identical feature vectors.
 */
export function projectDocs(docs: Doc[], X: number[][]): Point[] {
  if (!docs.length) return [];
  const [a, b] = X[0]?.length ? topComponents(X, 2) : [docs.map(() => 0), docs.map(() => 0)];
  const xs = normalise(a.map((v, i) => v + (hash01(docs[i].id) - 0.5) * 0.06));
  const ys = normalise(b.map((v, i) => v + (hash01(docs[i].id + 'y') - 0.5) * 0.06));
  return docs.map((_, i) => ({ x: xs[i], y: ys[i] }));
}

/** [tool_3 translate] r2 + r7_1 + r24 → r7_2: put a numeric attribute on the x-axis, keep r7's y. */
export function relayout(docs: Doc[], base: Point[], mode: LayoutMode): Point[] {
  if (mode.kind === 'concepts') return base;
  const raw = normalise(docs.map((d) => d.attrs[mode.attr] ?? 0));
  // small jitter so documents with equal attribute values do not sit on one line
  const xs = raw.map((x, i) => Math.min(1, Math.max(0, x + (hash01(docs[i].id + 'x') - 0.5) * 0.03)));
  return docs.map((_, i) => ({ x: xs[i], y: base[i].y }));
}
