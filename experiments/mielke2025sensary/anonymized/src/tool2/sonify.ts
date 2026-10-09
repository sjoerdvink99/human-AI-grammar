// P6 tool_2 translate: r9_2 + r10 → r17 (sonification mapping record).
// The newest filtered value is normalised against the field range seen so far (r10.min…r10.max):
// higher concentration → higher pitch and faster pulses (Geiger-counter-like).
import type { R9Sample, R10Field, R17Sonification, R18Audio } from '../state';

export const PITCH_RANGE: [number, number] = [220, 880];
export const PULSE_RANGE: [number, number] = [1, 10];

export function sonificationMapping(r9_2: R9Sample[], r10: R10Field): R17Sonification | null {
  const last = r9_2[r9_2.length - 1];
  if (!last) return null;
  const span = r10.max - r10.min;
  const level = span > 1e-6 ? Math.min(1, Math.max(0, (last.value - r10.min) / span)) : 0;
  return {
    level,
    // exponential pitch mapping so equal steps in level sound like equal musical intervals
    frequency: PITCH_RANGE[0] * Math.pow(PITCH_RANGE[1] / PITCH_RANGE[0], level),
    pulseRate: PULSE_RANGE[0] + (PULSE_RANGE[1] - PULSE_RANGE[0]) * level,
    gain: 0.15 + 0.35 * level,
  };
}

/** P6 tool_2 translate: r17 → r18 — concrete pulse-train parameters for the synthesizer. */
export function toAudio(r17: R17Sonification): R18Audio {
  const period = 1000 / r17.pulseRate;
  const pulseMs = Math.round(Math.min(120, period * 0.4));
  return { frequency: Math.round(r17.frequency), pulseMs, gapMs: Math.round(period - pulseMs), gain: r17.gain };
}
