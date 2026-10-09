// Curves are tables of control points {t, L, a, b}. Sampling uses monotone cubic
// (Fritsch–Carlson / PCHIP) interpolation per channel, which never overshoots, so a
// monotonic lightness table stays monotonic between control points.
import type { Lab } from './convert';
import type { ControlPoint, Curve } from '../types';

let counter = 0;
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function sortPoints(points: ControlPoint[]): ControlPoint[] {
  return [...points].sort((p, q) => p.t - q.t);
}

function pchipSlopes(xs: number[], ys: number[]): number[] {
  const n = xs.length;
  const h = xs.slice(1).map((x, i) => x - xs[i]);
  const d = h.map((hi, i) => (hi === 0 ? 0 : (ys[i + 1] - ys[i]) / hi));
  const m = new Array(n).fill(0);
  if (n === 2) return [d[0], d[0]];
  for (let i = 1; i < n - 1; i++) {
    if (d[i - 1] * d[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * h[i] + h[i - 1];
      const w2 = h[i] + 2 * h[i - 1];
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
  }
  const end = (h0: number, h1: number, d0: number, d1: number) => {
    let s = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
    if (Math.sign(s) !== Math.sign(d0)) s = 0;
    else if (Math.sign(d0) !== Math.sign(d1) && Math.abs(s) > Math.abs(3 * d0)) s = 3 * d0;
    return s;
  };
  m[0] = end(h[0], h[1], d[0], d[1]);
  m[n - 1] = end(h[n - 2], h[n - 3], d[n - 2], d[n - 3]);
  return m;
}

/** Build an interpolator t -> Lab for a curve. */
export function interpolator(curve: Curve): (t: number) => Lab {
  const pts = sortPoints(curve.points);
  if (pts.length === 0) return () => [50, 0, 0];
  if (pts.length === 1) return () => [pts[0].L, pts[0].a, pts[0].b];
  const xs = pts.map((p) => p.t);
  const chans = (['L', 'a', 'b'] as const).map((k) => {
    const ys = pts.map((p) => p[k]);
    return { ys, m: pchipSlopes(xs, ys) };
  });
  return (t: number) => {
    if (t <= xs[0]) return [pts[0].L, pts[0].a, pts[0].b];
    const last = pts[pts.length - 1];
    if (t >= xs[xs.length - 1]) return [last.L, last.a, last.b];
    let i = 0;
    while (i < xs.length - 2 && t > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const s = h === 0 ? 0 : (t - xs[i]) / h;
    const h00 = 2 * s ** 3 - 3 * s ** 2 + 1;
    const h10 = s ** 3 - 2 * s ** 2 + s;
    const h01 = -2 * s ** 3 + 3 * s ** 2;
    const h11 = s ** 3 - s ** 2;
    return chans.map(
      ({ ys, m }) => h00 * ys[i] + h10 * h * m[i] + h01 * ys[i + 1] + h11 * h * m[i + 1],
    ) as Lab;
  };
}

export function sampleCurve(curve: Curve, n: number): Lab[] {
  const f = interpolator(curve);
  return Array.from({ length: n }, (_, i) => f(n === 1 ? 0 : i / (n - 1)));
}

export const pointToLab = (p: ControlPoint): Lab => [p.L, p.a, p.b];
export const labToPoint = (t: number, [L, a, b]: Lab): ControlPoint => ({ t, L, a, b });
