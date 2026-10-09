// voice_configs: the parameter space explored with sliders in process 1.
export const VOICE_DIMENSIONS = [
  { key: 'pitch', label: 'Pitch', low: 'low', high: 'high' },
  { key: 'pitch_range', label: 'Intonation', low: 'monotone', high: 'lively' },
  { key: 'rate', label: 'Speaking rate', low: 'slow', high: 'fast' },
  { key: 'size', label: 'Vocal size', low: 'small', high: 'large' },
  { key: 'brightness', label: 'Brightness', low: 'dark', high: 'bright' },
  { key: 'robotness', label: 'Robotic quality', low: 'natural', high: 'robotic' },
];
export const DIM_KEYS = VOICE_DIMENSIONS.map((d) => d.key);
export const SLIDER_POSITIONS = [-1, -2 / 3, -1 / 3, 0, 1 / 3, 2 / 3, 1];

export const clamp = (v, lo = -1, hi = 1) => Math.max(lo, Math.min(hi, v));

export function neutralParams() {
  return Object.fromEntries(DIM_KEYS.map((k) => [k, 0]));
}

/** Validate/normalise a params object: every dimension present, numeric, in [-1, 1]. */
export function normaliseParams(p = {}) {
  const out = {};
  for (const k of DIM_KEYS) {
    const v = Number(p[k]);
    out[k] = Number.isFinite(v) ? clamp(v) : 0;
  }
  return out;
}

/** Dimension explored in a given round of the slider loop (cycles through all dimensions). */
export function dimensionForRound(round) {
  return DIM_KEYS[round % DIM_KEYS.length];
}
