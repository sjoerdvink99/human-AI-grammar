// P2 tool_3 translate: r3 (raw counts) + r8 (parameters) → r9_1 (calibrated samples, ppm).
// The robot's on-board calibration only uses r8.gain and r8.offset.
import type { R3RawReading, R8Params, R9Sample } from '../state';

export function calibrate(r3: R3RawReading[], r8: R8Params): R9Sample[] {
  return r3.map((r) => ({ t: r.t, x: r.x, y: r.y, value: Math.max(0, (r.raw - r8.offset) * r8.gain) }));
}
