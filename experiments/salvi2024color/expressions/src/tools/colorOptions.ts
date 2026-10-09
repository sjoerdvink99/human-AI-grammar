// Process 4: tool generate — colour options around the colour at the selected position.
import { gamutMap, labToHex, labToLch, lchToLab } from '../color/convert';
import { interpolator, newId } from '../color/curve';
import type { ColorOption, Curve } from '../types';

export function generateColorOptions(curve: Curve, position: number): ColorOption[] {
  const base = gamutMap(interpolator(curve)(position));
  const [L, C, h] = labToLch(base);
  const raw: { L: number; C: number; h: number; label: string }[] = [];
  for (const dL of [8, 0, -8]) {
    for (const dh of [-30, -15, 0, 15, 30]) {
      raw.push({
        L: L + dL,
        C,
        h: h + dh,
        label: dL === 0 && dh === 0 ? 'current' : `L${dL >= 0 ? '+' : ''}${dL} h${dh >= 0 ? '+' : ''}${dh}°`,
      });
    }
  }
  for (const f of [0.5, 0.75, 1.25, 1.5]) raw.push({ L, C: C * f + (f > 1 ? 5 : 0), h, label: `C×${f}` });
  const seen = new Set<string>();
  const out: ColorOption[] = [];
  for (const o of raw) {
    const lab = gamutMap(lchToLab([Math.min(100, Math.max(0, o.L)), o.C, o.h]));
    const hex = labToHex(lab);
    if (seen.has(hex)) continue;
    seen.add(hex);
    out.push({ id: newId('opt'), lab, hex, label: o.label });
  }
  return out;
}
