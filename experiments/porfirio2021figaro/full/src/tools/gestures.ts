// [tool_1 assign]: gesture recognition from figurine controller input.
// joystick_signals → gesture_labels.
//   A tap (< 600 ms)       → wave
//   A hold (≥ 600 ms)      → beckon
//   B press                → point
//   stick up/down shaking  → nod
//   stick left/right shake → shake_head
import type { Figurine, GestureLabel, JoystickSignal } from "../../shared/types.ts";

export const HOLD_MS = 600;
const SHAKE_WINDOW_MS = 1500;
const SHAKE_THRESHOLD = 0.5;

export function recognizeGestures(signals: JoystickSignal[]): GestureLabel[] {
  const out: GestureLabel[] = [];
  for (const who of ["human", "robot"] as Figurine[]) {
    const sig = signals.filter((s) => s.figurine === who).sort((a, b) => a.t - b.t);
    // Buttons
    const down: Partial<Record<"A" | "B", number>> = {};
    for (const s of sig) {
      if (!s.button) continue;
      if (s.pressed) down[s.button] = s.t;
      else if (down[s.button] !== undefined) {
        const t0 = down[s.button]!;
        delete down[s.button];
        if (s.button === "B") out.push({ t: t0, figurine: who, gesture: "point" });
        else out.push({ t: t0, figurine: who, gesture: s.t - t0 >= HOLD_MS ? "beckon" : "wave" });
      }
    }
    // Stick shakes: count sign alternations of the dominant axis beyond threshold.
    const stick = sig.filter((s) => !s.button);
    for (const axis of ["y", "x"] as const) {
      let lastSign = 0;
      let flips: number[] = [];
      for (const s of stick) {
        const v = axis === "y" ? s.stickY : s.stickX;
        const other = axis === "y" ? s.stickX : s.stickY;
        if (Math.abs(v) < SHAKE_THRESHOLD || Math.abs(v) < Math.abs(other)) continue;
        const sign = Math.sign(v);
        if (sign !== lastSign) {
          flips.push(s.t);
          lastSign = sign;
          flips = flips.filter((ft) => s.t - ft <= SHAKE_WINDOW_MS);
          if (flips.length >= 3) {
            out.push({ t: flips[0], figurine: who, gesture: axis === "y" ? "nod" : "shake_head" });
            flips = [];
            lastSign = 0;
          }
        }
      }
    }
  }
  return out.sort((a, b) => a.t - b.t);
}
