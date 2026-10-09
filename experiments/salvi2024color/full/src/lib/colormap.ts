// Interpolation of a control-point curve and the [tool translate] curve → gradient step.
import type { Colormap, ControlPoint, Curve, Lab } from '../types';
import { clipToGamut, labToHex } from './color';

export const COLORMAP_SAMPLES = 256;

export const evenT = (k: number) => Array.from({ length: k }, (_, i) => (k === 1 ? 0 : i / (k - 1)));

export function curveFromLabs(labs: Lab[]): Curve {
  const ts = evenT(labs.length);
  return { points: labs.map((l, i) => ({ t: ts[i], L: l[0], a: l[1], b: l[2] })) };
}

export const pointLab = (p: ControlPoint): Lab => [p.L, p.a, p.b];
export const curveLabs = (c: Curve): Lab[] => c.points.map(pointLab);

/** Uniform Catmull-Rom interpolation of evenly spaced control points in CIELAB. */
export function sampleLabs(labs: Lab[], t: number): Lab {
  const k = labs.length;
  if (k === 1) return labs[0];
  const s = Math.min(Math.max(t, 0), 1) * (k - 1);
  const i = Math.min(Math.floor(s), k - 2);
  const u = s - i;
  const p0 = labs[Math.max(i - 1, 0)], p1 = labs[i], p2 = labs[i + 1], p3 = labs[Math.min(i + 2, k - 1)];
  const u2 = u * u, u3 = u2 * u;
  const out: Lab = [0, 0, 0];
  for (let d = 0; d < 3; d++) {
    out[d] =
      0.5 *
      (2 * p1[d] +
        (-p0[d] + p2[d]) * u +
        (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * u2 +
        (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * u3);
  }
  return out;
}

export const sampleCurve = (curve: Curve, t: number) => sampleLabs(curveLabs(curve), t);

/** [tool translate]: control points → continuous gradient (256 in-gamut sRGB samples). */
export function renderColormap(curve: Curve, n = COLORMAP_SAMPLES): Colormap {
  const labs = curveLabs(curve);
  const hex: string[] = [];
  for (let i = 0; i < n; i++) hex.push(labToHex(clipToGamut(sampleLabs(labs, i / (n - 1)))));
  return { hex };
}

export function cssGradient(cm: Colormap, stops = 32): string {
  const parts: string[] = [];
  for (let i = 0; i < stops; i++) {
    const idx = Math.round((i / (stops - 1)) * (cm.hex.length - 1));
    parts.push(`${cm.hex[idx]} ${((i / (stops - 1)) * 100).toFixed(1)}%`);
  }
  return `linear-gradient(to right, ${parts.join(', ')})`;
}
