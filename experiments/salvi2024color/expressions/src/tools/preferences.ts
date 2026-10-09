// Processes 1–2: preferences -> pref_curve (tool generate) and normalisation (tool modify).
import { gamutMap, labToHex, labToLch, lchToLab } from '../color/convert';
import { newId } from '../color/curve';
import type { Curve, Preference, Settings } from '../types';

/** tool modify (process 2): validate edited preferences — clamp positions, gamut-map colours, sort. */
export function normalizePreferences(prefs: Preference[]): Preference[] {
  return prefs
    .map((p) => {
      const lab = gamutMap(p.lab);
      return { ...p, position: Math.min(1, Math.max(0, p.position)), lab, hex: labToHex(lab) };
    })
    .sort((a, b) => a.position - b.position);
}

/**
 * tool generate (process 1): interpolate a curve through the preferences.
 * With a single preference the curve spans the settings' lightness range at that hue.
 */
export function generatePrefCurve(settings: Settings, prefs: Preference[]): Curve | null {
  const sorted = [...prefs].sort((a, b) => a.position - b.position);
  if (sorted.length === 0) return null;
  if (sorted.length === 1) {
    const p = sorted[0];
    const [, C, h] = labToLch(p.lab);
    const dark = gamutMap(lchToLab([settings.lightnessMin, C * 0.6, h]));
    const light = gamutMap(lchToLab([settings.lightnessMax, C * 0.3, h]));
    const [start, end] = settings.direction === 'dark-to-light' ? [dark, light] : [light, dark];
    const pts = [{ t: p.position, L: p.lab[0], a: p.lab[1], b: p.lab[2] }];
    if (p.position > 0.02) pts.unshift({ t: 0, L: start[0], a: start[1], b: start[2] });
    if (p.position < 0.98) pts.push({ t: 1, L: end[0], a: end[1], b: end[2] });
    return { id: newId('pref-curve'), points: pts };
  }
  return {
    id: newId('pref-curve'),
    points: sorted.map((p) => ({ t: p.position, L: p.lab[0], a: p.lab[1], b: p.lab[2] })),
  };
}
