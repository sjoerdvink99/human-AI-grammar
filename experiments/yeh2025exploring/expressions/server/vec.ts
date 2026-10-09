export const dot = (a: number[], b: number[]) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
export const norm = (a: number[]) => Math.sqrt(dot(a, a));
export const normalize = (a: number[]) => { const n = norm(a) || 1; return a.map((x) => x / n); };
export const cosine = (a: number[], b: number[]) => dot(a, b) / ((norm(a) * norm(b)) || 1);

/** Indices of the k vectors most cosine-similar to q. */
export function topK(q: number[], vs: number[][], k: number): { index: number; score: number }[] {
  return vs.map((v, index) => ({ index, score: cosine(q, v) }))
    .sort((a, b) => b.score - a.score).slice(0, k);
}

/** Spherical linear interpolation between unit vectors. */
export function slerp(a: number[], b: number[], t: number): number[] {
  const ua = normalize(a), ub = normalize(b);
  const omega = Math.acos(Math.max(-1, Math.min(1, dot(ua, ub))));
  if (omega < 1e-6) return ua;
  const s = Math.sin(omega);
  const wa = Math.sin((1 - t) * omega) / s, wb = Math.sin(t * omega) / s;
  return ua.map((x, i) => wa * x + wb * ub[i]);
}

/** Deterministic PRNG so training / clustering are reproducible. */
export function rng(seed = 42) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
