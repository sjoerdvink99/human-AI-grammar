// tool_2 — force-data filtering, communication and vibrotactile signal generation (external PC side).
import { Kalman1D } from '../shared/kalman';
import { vibrationPattern } from '../shared/vibration';
import type { VibrationPattern } from '../shared/types';

export const DEFAULT_TARGET_FORCE = 10; // N

/** Process 2, tool_2 translate: force_2 + target_force_1 → force_deviation_1. */
export function forceDeviation(force: number, target: number): number {
  return force - target;
}

export class ForceBridge {
  readonly kalman = new Kalman1D({ q: 0.02, r: 0.4 });
  targetForce = DEFAULT_TARGET_FORCE;
  vibrotactileEnabled = true;
  force2 = 0;
  deviation = 0;
  pattern: VibrationPattern | null = null;

  /** Runs on every force_1 sample. */
  process(force1: number): void {
    // Process 2, tool_2 modify: Kalman filter force_1 → force_2
    this.force2 = this.kalman.update(force1);
    // Process 2, tool_2 translate: → force_deviation_1
    this.deviation = forceDeviation(this.force2, this.targetForce);
    // Process 6, tool_2 translate: → vibration_pattern_1 (only when vibrotactile feedback is enabled)
    this.pattern = this.vibrotactileEnabled ? vibrationPattern(this.force2, this.deviation) : null;
  }
}
