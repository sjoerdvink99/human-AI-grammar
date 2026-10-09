// Shared constraint: keep lightness monotonic (per half for diverging maps),
// never moving the points marked as fixed (user preferences).
import type { ControlPoint, Settings } from '../types';

interface Item {
  p: ControlPoint;
  fixed: boolean;
}

function clampRun(items: Item[], sign: number) {
  // Work in "increasing" space by multiplying by sign.
  let prev = -Infinity;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const v = sign * it.p.L;
    if (it.fixed) {
      prev = v;
      continue;
    }
    let upper = Infinity;
    for (let j = i + 1; j < items.length; j++) if (items[j].fixed) upper = Math.min(upper, sign * items[j].p.L);
    const lo = prev;
    const hi = Math.max(prev, upper);
    const nv = Math.min(hi, Math.max(lo, v));
    it.p.L = sign * nv;
    prev = nv;
  }
}

export function enforceLightness(
  settings: Settings,
  points: ControlPoint[],
  isFixed: (p: ControlPoint) => boolean,
): ControlPoint[] {
  const pts = points.map((p) => ({ ...p })).sort((a, b) => a.t - b.t);
  if (!settings.monotonicLightness) return pts;
  const sign = settings.direction === 'dark-to-light' ? 1 : -1;
  const items = pts.map((p) => ({ p, fixed: isFixed(p) }));
  if (settings.kind === 'sequential') {
    clampRun(items, sign);
  } else {
    clampRun(items.filter((it) => it.p.t <= 0.5), sign);
    clampRun(items.filter((it) => it.p.t >= 0.5).reverse(), sign);
  }
  return pts;
}
