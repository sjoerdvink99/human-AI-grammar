export const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / (v.length || 1);
export const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);
export function std(v: number[]): number {
  const m = mean(v);
  return Math.sqrt(mean(v.map((x) => (x - m) ** 2)));
}
/** least-squares slope of y over x, plus r */
export function regression(x: number[], y: number[]) {
  const mx = mean(x);
  const my = mean(y);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  const slope = sxx ? sxy / sxx : 0;
  const r = sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
  return { slope, r };
}
