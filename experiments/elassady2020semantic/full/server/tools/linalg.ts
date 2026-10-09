// Small dense linear-algebra helpers (no external deps). Deterministic via seeded RNG.

export type Vec = Float64Array;

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function dot(a: Vec, b: Vec): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function norm(a: Vec): number {
  return Math.sqrt(dot(a, a));
}

export function normalize(a: Vec): Vec {
  const n = norm(a) || 1;
  const out = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] / n;
  return out;
}

export function cosine(a: Vec, b: Vec): number {
  const d = norm(a) * norm(b);
  return d === 0 ? 0 : dot(a, b) / d;
}

export function mean(vectors: Vec[]): Vec {
  const dim = vectors[0]?.length ?? 0;
  const out = new Float64Array(dim);
  for (const v of vectors) for (let i = 0; i < dim; i++) out[i] += v[i];
  for (let i = 0; i < dim; i++) out[i] /= Math.max(1, vectors.length);
  return out;
}

/** Jacobi eigen-decomposition of a symmetric matrix. Returns eigenvalues (desc) and column eigenvectors. */
export function symmetricEigen(A: number[][]): { values: number[]; vectors: number[][] } {
  const n = A.length;
  const a = A.map((r) => r.slice());
  const v: number[][] = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) off += a[i][j] * a[i][j];
    if (off < 1e-18) break;
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(a[p][q]) < 1e-15) continue;
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k][p];
          const akq = a[k][q];
          a[k][p] = c * akp - s * akq;
          a[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p][k];
          const aqk = a[q][k];
          a[p][k] = c * apk - s * aqk;
          a[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k][p];
          const vkq = v[k][q];
          v[k][p] = c * vkp - s * vkq;
          v[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }
  const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => a[j][j] - a[i][i]);
  return {
    values: order.map((i) => a[i][i]),
    vectors: v.map((row) => order.map((i) => row[i])),
  };
}

/** Orthonormalise the columns of an (n x k) matrix stored as k column vectors (modified Gram-Schmidt). */
function orthonormalColumns(cols: Vec[]): Vec[] {
  const out: Vec[] = [];
  for (const c of cols) {
    const v = Float64Array.from(c);
    for (const q of out) {
      const d = dot(v, q);
      for (let i = 0; i < v.length; i++) v[i] -= d * q[i];
    }
    const n = norm(v);
    if (n > 1e-10) {
      for (let i = 0; i < v.length; i++) v[i] /= n;
      out.push(v);
    }
  }
  return out;
}

/** Multiply symmetric dense matrix M (rows) by column vector x. */
function matVec(M: Vec[], x: Vec): Vec {
  const out = new Float64Array(M.length);
  for (let i = 0; i < M.length; i++) out[i] = dot(M[i], x);
  return out;
}

/**
 * Randomised truncated eigendecomposition of a symmetric PSD-ish matrix M (n x n).
 * Returns top-k eigenpairs; used for the SVD of the symmetric PPMI matrix.
 */
export function randomizedSymmetricEigen(M: Vec[], k: number, seed = 7): { values: number[]; vectors: Vec[] } {
  const n = M.length;
  const rand = mulberry32(seed);
  const p = Math.min(n, k + 10);
  let Q = orthonormalColumns(
    Array.from({ length: p }, () => Float64Array.from({ length: n }, () => rand() * 2 - 1)),
  );
  for (let it = 0; it < 4; it++) Q = orthonormalColumns(Q.map((q) => matVec(M, q)));
  // B = Q^T M Q (small)
  const MQ = Q.map((q) => matVec(M, q));
  const B = Q.map((qi) => MQ.map((mqj) => dot(qi, mqj)));
  const { values, vectors } = symmetricEigen(B);
  const kk = Math.min(k, Q.length);
  const outVecs: Vec[] = [];
  for (let c = 0; c < kk; c++) {
    const v = new Float64Array(n);
    for (let j = 0; j < Q.length; j++) {
      const w = vectors[j][c];
      for (let i = 0; i < n; i++) v[i] += w * Q[j][i];
    }
    outVecs.push(v);
  }
  return { values: values.slice(0, kk), vectors: outVecs };
}

/** Classical MDS of a distance matrix into 2-D. */
export function classicalMDS(D: number[][]): [number, number][] {
  const n = D.length;
  if (n === 0) return [];
  if (n === 1) return [[0, 0]];
  const D2 = D.map((r) => r.map((d) => d * d));
  const rowMean = D2.map((r) => r.reduce((s, x) => s + x, 0) / n);
  const total = rowMean.reduce((s, x) => s + x, 0) / n;
  const B = D2.map((r, i) => r.map((d, j) => -0.5 * (d - rowMean[i] - rowMean[j] + total)));
  const { values, vectors } = symmetricEigen(B);
  const l1 = Math.sqrt(Math.max(values[0] ?? 0, 0));
  const l2 = Math.sqrt(Math.max(values[1] ?? 0, 0));
  return vectors.map((row) => [row[0] * l1, (row[1] ?? 0) * l2]);
}

/** PCA of a set of vectors into 2-D (centred). */
export function pca2(vectors: Vec[]): [number, number][] {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [[0, 0]];
  const mu = mean(vectors);
  const X = vectors.map((v) => v.map((x, i) => x - mu[i]) as Vec);
  // Gram matrix (n x n) is fine for small n.
  const G = X.map((a) => X.map((b) => dot(a, b)));
  const { values, vectors: ev } = symmetricEigen(G);
  const s1 = Math.sqrt(Math.max(values[0] ?? 0, 0));
  const s2 = Math.sqrt(Math.max(values[1] ?? 0, 0));
  return ev.map((row) => [row[0] * s1, (row[1] ?? 0) * s2]);
}

/** Deterministic k-means (k-means++ init with seeded RNG) on unit vectors using cosine. */
export function kmeans(vectors: Vec[], k: number, seed = 11, iters = 30): number[] {
  const n = vectors.length;
  if (n === 0) return [];
  k = Math.max(1, Math.min(k, n));
  const rand = mulberry32(seed);
  const centers: Vec[] = [vectors[Math.floor(rand() * n)]];
  while (centers.length < k) {
    const d = vectors.map((v) => Math.min(...centers.map((c) => 1 - cosine(v, c))) ** 2);
    const total = d.reduce((s, x) => s + x, 0);
    let r = rand() * total;
    let idx = 0;
    for (; idx < n - 1; idx++) {
      r -= d[idx];
      if (r <= 0) break;
    }
    centers.push(vectors[idx]);
  }
  let assign = new Array(n).fill(0);
  for (let it = 0; it < iters; it++) {
    const next = vectors.map((v) => {
      let best = 0;
      let bs = -Infinity;
      centers.forEach((c, j) => {
        const s = cosine(v, c);
        if (s > bs) {
          bs = s;
          best = j;
        }
      });
      return best;
    });
    const changed = next.some((x, i) => x !== assign[i]);
    assign = next;
    for (let j = 0; j < k; j++) {
      const members = vectors.filter((_, i) => assign[i] === j);
      if (members.length) centers[j] = mean(members);
    }
    if (!changed && it > 0) break;
  }
  return assign;
}
