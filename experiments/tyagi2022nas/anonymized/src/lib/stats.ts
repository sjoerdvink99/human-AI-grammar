/** Small dense linear-algebra helpers. Matrices are row-major number[][]. */

export function mean(xs: number[]): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

export function std(xs: number[]): number {
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1));
}

/** Column-standardize rows (N × p) and return columns (p × N). */
export function standardizedColumns(rows: number[][]): number[][] {
  const p = rows[0]?.length ?? 0;
  const cols: number[][] = [];
  for (let j = 0; j < p; j++) {
    const c = rows.map((r) => r[j]);
    const m = mean(c);
    const s = std(c) || 1;
    cols.push(c.map((v) => (v - m) / s));
  }
  return cols;
}

export function dot(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

/** Solve A x = b with Gaussian elimination and partial pivoting. */
export function solve(A: number[][], b: number[]): number[] {
  const n = A.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / d;
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / (M[i][i] || 1e-12));
}

export function inverse(A: number[][]): number[][] {
  const cols = A.map((_, j) => solve(A, A.map((__, i) => (i === j ? 1 : 0))));
  return A.map((_, i) => cols.map((c) => c[i]));
}

/** Correlation matrix of standardized columns (p × N). */
export function correlation(cols: number[][]): number[][] {
  const N = cols[0]?.length ?? 1;
  return cols.map((a) => cols.map((b) => dot(a, b) / (N - 1)));
}

/** Partial correlations from the (ridge-regularized) precision matrix. */
export function partialCorrelation(cols: number[][]): number[][] {
  const R = correlation(cols).map((r, i) => r.map((v, j) => (i === j ? v + 1e-3 : v)));
  const P = inverse(R);
  return P.map((r, i) => r.map((v, j) => (i === j ? 1 : -v / Math.sqrt(P[i][i] * P[j][j]))));
}

export interface OlsResult {
  coef: number[];
  rss: number;
}

/** Least squares of y on the given predictor columns (data already centered, no intercept). */
export function ols(X: number[][], y: number[]): OlsResult {
  if (X.length === 0) return { coef: [], rss: dot(y, y) };
  const XtX = X.map((a) => X.map((b) => dot(a, b)));
  XtX.forEach((r, i) => (r[i] += 1e-8));
  const coef = solve(XtX, X.map((a) => dot(a, y)));
  let rss = 0;
  for (let t = 0; t < y.length; t++) {
    let pred = 0;
    for (let k = 0; k < X.length; k++) pred += coef[k] * X[k][t];
    rss += (y[t] - pred) ** 2;
  }
  return { coef, rss };
}

/** Classical multidimensional scaling of a distance matrix into 2-D. */
export function classicalMDS(D: number[][]): [number, number][] {
  const n = D.length;
  if (n === 0) return [];
  const D2 = D.map((r) => r.map((v) => v * v));
  const rowM = D2.map(mean);
  const all = mean(rowM);
  const B = D2.map((r, i) => r.map((v, j) => -0.5 * (v - rowM[i] - rowM[j] + all)));
  const vecs: number[][] = [];
  const vals: number[] = [];
  for (let k = 0; k < 2; k++) {
    let v = B.map((_, i) => Math.sin(i * 12.9898 + k * 78.233 + 1));
    let lambda = 0;
    for (let it = 0; it < 200; it++) {
      let w = B.map((r) => dot(r, v));
      for (let p = 0; p < vecs.length; p++) {
        const proj = dot(w, vecs[p]);
        w = w.map((x, i) => x - proj * vecs[p][i]);
      }
      const norm = Math.sqrt(dot(w, w)) || 1;
      lambda = norm;
      v = w.map((x) => x / norm);
    }
    vecs.push(v);
    vals.push(Math.max(0, lambda));
  }
  return D.map((_, i) => [vecs[0][i] * Math.sqrt(vals[0]), vecs[1][i] * Math.sqrt(vals[1])]);
}
