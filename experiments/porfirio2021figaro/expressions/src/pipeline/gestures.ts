import type { Gesture, GestureLabel, JoystickSample } from '../types';
import { uid } from './geometry';

export const DEFLECTION = 0.5;
export const GAP_MS = 250;

/**
 * [tool_1 assign] joystick_signals_1 -> gesture_labels_1
 * Segments stick deflections and maps each to a robot gesture:
 * up = nod, down = bow, left/right = point, left-right shaking = wave.
 */
export function assignGestures(signals: JoystickSample[]): GestureLabel[] {
  const s = [...signals].sort((a, b) => a.t - b.t);
  const segments: JoystickSample[][] = [];
  let cur: JoystickSample[] = [];
  let lastActive = -Infinity;
  for (const p of s) {
    const active = Math.hypot(p.x, p.y) >= DEFLECTION;
    if (!active) continue;
    if (cur.length && p.t - lastActive > GAP_MS) {
      segments.push(cur);
      cur = [];
    }
    cur.push(p);
    lastActive = p.t;
  }
  if (cur.length) segments.push(cur);
  return segments.map((seg) => ({
    id: uid('ges'),
    t: seg[0].t,
    tEnd: seg[seg.length - 1].t,
    gesture: classify(seg),
  }));
}

function classify(seg: JoystickSample[]): Gesture {
  let flips = 0;
  let prev = 0;
  let h = 0;
  let v = 0;
  for (const p of seg) {
    if (Math.abs(p.x) >= Math.abs(p.y)) {
      h++;
      const sign = Math.sign(p.x);
      if (prev && sign && sign !== prev) flips++;
      if (sign) prev = sign;
    } else v++;
  }
  if (flips >= 2) return 'wave';
  if (h >= v) {
    const mx = seg.reduce((a, p) => a + p.x, 0);
    return mx < 0 ? 'point_left' : 'point_right';
  }
  const my = seg.reduce((a, p) => a + p.y, 0);
  return my > 0 ? 'nod' : 'bow';
}
