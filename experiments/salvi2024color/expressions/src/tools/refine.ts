// Processes 4–5: turning chosen colours / edited curves into preferences, and
// modifying the selected curve so it honours those preferences.
import { gamutMap, labToHex } from '../color/convert';
import { newId } from '../color/curve';
import { enforceLightness } from './lightness';
import type { ColorOption, ControlPoint, Curve, Preference, Settings } from '../types';

/** Pins closer than this replace each other / nearby control points. */
export const PIN_RADIUS = 0.04;

/** tool translate (process 4): chosen colour at a position -> preferences_3 (adds a pin). */
export function colorToPreference(
  prefs: Preference[],
  position: number,
  chosen: ColorOption,
): Preference[] {
  const pin: Preference = { id: newId('pin'), position, lab: chosen.lab, hex: chosen.hex, pinned: true };
  return [...prefs.filter((p) => !(p.pinned && Math.abs(p.position - position) < PIN_RADIUS)), pin].sort(
    (a, b) => a.position - b.position,
  );
}

/** tool modify (process 4): curve + preferences -> curve that passes through every pin. */
export function applyPreferences(settings: Settings, curve: Curve, prefs: Preference[]): Curve {
  const pins = prefs.filter((p) => p.pinned);
  const kept = curve.points.filter((pt) => pins.every((p) => Math.abs(p.position - pt.t) >= PIN_RADIUS));
  const pinPts: ControlPoint[] = pins.map((p) => ({ t: p.position, L: p.lab[0], a: p.lab[1], b: p.lab[2] }));
  const isPin = (pt: ControlPoint) => pins.some((p) => Math.abs(p.position - pt.t) < 1e-9);
  const pts = enforceLightness(settings, [...kept, ...pinPts], isPin).map((pt) => {
    const [L, a, b] = gamutMap([pt.L, pt.a, pt.b]);
    return { t: pt.t, L, a, b };
  });
  return { id: newId('selected'), points: pts };
}

/**
 * tool translate (process 5): edited curve -> preferences_4. Every control point becomes a
 * preference; it stays pinned if it was a pin before or if the human moved it.
 */
export function curveToPreferences(
  curve: Curve,
  previous: Preference[],
  movedIndex: number | null,
): Preference[] {
  return curve.points.map((pt, i) => {
    const lab = gamutMap([pt.L, pt.a, pt.b]);
    const wasPinned = previous.some((p) => p.pinned && Math.abs(p.position - pt.t) < 1e-6);
    return {
      id: newId('pref'),
      position: pt.t,
      lab,
      hex: labToHex(lab),
      pinned: wasPinned || i === movedIndex,
    };
  });
}

/** tool modify (process 5): preferences_4 -> selected_curve_4 (constraints re-applied). */
export function rebuildFromPreferences(settings: Settings, prefs: Preference[]): Curve {
  const pts = prefs.map((p) => ({ t: p.position, L: p.lab[0], a: p.lab[1], b: p.lab[2] }));
  const isPinned = (pt: ControlPoint) =>
    prefs.some((p) => p.pinned && Math.abs(p.position - pt.t) < 1e-9);
  const fixed = enforceLightness(settings, pts, isPinned).map((pt) => {
    const [L, a, b] = gamutMap([pt.L, pt.a, pt.b]);
    return { t: Math.min(1, Math.max(0, pt.t)), L, a, b };
  });
  return { id: newId('selected'), points: fixed };
}
