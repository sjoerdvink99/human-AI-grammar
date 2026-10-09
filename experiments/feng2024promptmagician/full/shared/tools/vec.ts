export const dot = (a: number[], b: number[]) => a.reduce((s, v, i) => s + v * (b[i] ?? 0), 0);
export const norm = (a: number[]) => Math.sqrt(dot(a, a));
export const normalize = (a: number[]) => {
  const n = norm(a);
  return n === 0 ? a.map(() => 0) : a.map((v) => v / n);
};
export const cosine = (a: number[], b: number[]) => {
  const d = norm(a) * norm(b);
  return d === 0 ? 0 : dot(a, b) / d;
};
export const mean = (vs: number[][]) => {
  if (vs.length === 0) return [];
  const out = new Array(vs[0].length).fill(0);
  for (const v of vs) v.forEach((x, i) => (out[i] += x / vs.length));
  return out;
};
