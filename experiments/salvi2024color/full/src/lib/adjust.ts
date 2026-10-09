// P4 local adjustments and P5 edit translation.
import type { ColorOption, Curve, Preference } from '../types';
import { clipToGamut, labToHex, labToLch, lchToLab } from './color';
import { sampleCurve } from './colormap';

export const newId = () => Math.random().toString(36).slice(2, 10);

/** P4 [tool generate]: suggested hue or chroma alternatives for the colour at color_position. */
export function colorOptions(curve: Curve, t: number): ColorOption[] {
  const [L, C, h] = labToLch(sampleCurve(curve, t));
  const opts: ColorOption[] = [];
  for (const d of [-30, -15, 15, 30]) {
    opts.push({ kind: 'hue', delta: d, label: `hue ${d > 0 ? '+' : ''}${d}°`, hex: labToHex(clipToGamut(lchToLab([L, Math.max(C, 12), h + d]))) });
  }
  for (const d of [-20, 20]) {
    opts.push({ kind: 'chroma', delta: d, label: `chroma ${d > 0 ? '+' : ''}${d}`, hex: labToHex(clipToGamut(lchToLab([L, Math.max(0, C + d), h]))) });
  }
  return opts;
}

export const ADJUST_EXTENT = 0.1;

/** P4 [tool translate]: chosen_color + color_position → a block on the preference shelf (preferences_3). */
export function optionToPreference(option: ColorOption, t: number, shelf: Preference[]): Preference[] {
  // replace a block that already sits on this spot so repeated adjustments do not pile up
  const rest = shelf.filter((p) => Math.abs(p.position - t) > ADJUST_EXTENT / 2);
  return [...rest, { id: newId(), color: option.hex, position: t, extent: ADJUST_EXTENT }];
}

/** P5 [tool translate]: edited control points (selected_curve_3) → blocks on the shelf (preferences_4). */
export function editsToPreferences(edited: Curve, editedIdx: number[], shelf: Preference[]): Preference[] {
  const k = edited.points.length;
  const extent = Math.min(0.15, 0.8 / Math.max(1, k - 1));
  let out = shelf;
  for (const i of editedIdx) {
    const p = edited.points[i];
    out = out.filter((q) => Math.abs(q.position - p.t) > extent / 2);
    out = [...out, { id: newId(), color: labToHex(clipToGamut([p.L, p.a, p.b])), position: p.t, extent }];
  }
  return out;
}
