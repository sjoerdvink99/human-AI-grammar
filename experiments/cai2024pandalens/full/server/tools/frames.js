// tool_3 — frame comparison library. Deterministic comparison of downscaled grayscale frames.
let previous = null;
export const TRANSITION_THRESHOLD = 0.12;

/** @param {number[]} gray  values 0–255 of a small grayscale thumbnail (same size every call) */
export function compareFrames(gray) {
  if (!Array.isArray(gray) || !gray.length) return { scene_transition: false, difference: 0 };
  if (!previous || previous.length !== gray.length) {
    previous = gray;
    return { scene_transition: true, difference: 1 };
  }
  // mean absolute pixel difference plus 16-bin histogram distance (robust to small motion)
  let mad = 0;
  const h1 = new Array(16).fill(0), h2 = new Array(16).fill(0);
  for (let i = 0; i < gray.length; i++) {
    mad += Math.abs(gray[i] - previous[i]);
    h1[Math.min(15, gray[i] >> 4)]++;
    h2[Math.min(15, previous[i] >> 4)]++;
  }
  mad /= gray.length * 255;
  let hist = 0;
  for (let b = 0; b < 16; b++) hist += Math.abs(h1[b] - h2[b]);
  hist /= 2 * gray.length;
  const difference = Math.max(mad, hist);
  previous = gray;
  return { scene_transition: difference > TRANSITION_THRESHOLD, difference: +difference.toFixed(3) };
}
