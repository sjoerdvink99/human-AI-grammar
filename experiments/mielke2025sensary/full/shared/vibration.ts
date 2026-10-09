// Process 6, tool_2 translate: force_2 + force_deviation_1 → vibration_pattern_1.
// Double pulses = insufficient force, single pulses = excessive force,
// the pause between pulse groups shortens as the deviation grows.
import { clamp, lerp } from './math';
import type { VibrationPattern } from './types';

export const VIBRATION = {
  toleranceN: 1.0,     // |deviation| within this band → no vibration ("near target")
  saturationN: 10,     // deviation at which the pause is shortest
  pulseMs: 90,
  gapMs: 90,
  maxPauseMs: 1000,
  minPauseMs: 120,
};

export function forceBand(deviation: number, tol = VIBRATION.toleranceN): 'below' | 'near' | 'above' {
  if (deviation < -tol) return 'below';
  if (deviation > tol) return 'above';
  return 'near';
}

export function vibrationPattern(force: number, deviation: number): VibrationPattern {
  const band = forceBand(deviation);
  // no contact → nothing to signal
  if (band === 'near' || force < 0.2) {
    return { kind: 'none', pulseMs: 0, gapMs: 0, pauseMs: 0, deviation };
  }
  const t = clamp((Math.abs(deviation) - VIBRATION.toleranceN) / (VIBRATION.saturationN - VIBRATION.toleranceN), 0, 1);
  const pauseMs = Math.round(lerp(VIBRATION.maxPauseMs, VIBRATION.minPauseMs, t));
  return {
    kind: band === 'below' ? 'double' : 'single',
    pulseMs: VIBRATION.pulseMs,
    gapMs: band === 'below' ? VIBRATION.gapMs : 0,
    pauseMs,
    deviation,
  };
}
