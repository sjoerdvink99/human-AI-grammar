// tool translate: curve (tabular) -> colormap (visual).
import { gamutMap, inGamut, labToRgb } from './convert';
import { sampleCurve } from './curve';
import type { Colormap, Curve } from '../types';

export const COLORMAP_SAMPLES = 256;

export function curveToColormap(curve: Curve, n = COLORMAP_SAMPLES): Colormap {
  const labs = sampleCurve(curve, n);
  return {
    curveId: curve.id,
    colors: labs.map((lab) => labToRgb(gamutMap(lab))),
    clipped: labs.map((lab) => !inGamut(lab)),
  };
}

/** Colour of a colormap at t in [0,1] (nearest sample). */
export function colormapAt(cm: Colormap, t: number) {
  const i = Math.round(Math.min(1, Math.max(0, t)) * (cm.colors.length - 1));
  return cm.colors[i];
}
