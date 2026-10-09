// model_2: shot boundary detection, then [model_2 select] of thumbnail candidates per step.
// No neural shot detector runs offline here, so this is a classical colour-histogram
// difference detector (adaptive threshold) running on frames decoded in the browser.
import type { Frame, Step } from '../types';
import type { FrameGrabber } from './frames';

const BINS = 4; // per channel -> 64 bins

export function histogram(px: Uint8ClampedArray): Float32Array {
  const h = new Float32Array(BINS ** 3);
  const n = px.length / 4;
  for (let i = 0; i < px.length; i += 4) {
    const r = (px[i] * BINS) >> 8, g = (px[i + 1] * BINS) >> 8, b = (px[i + 2] * BINS) >> 8;
    h[r * BINS * BINS + g * BINS + b] += 1 / n;
  }
  return h;
}

/** Half L1 distance between normalised histograms, in [0,1]. */
export function histDistance(a: Float32Array, b: Float32Array): number {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i] - b[i]);
  return d / 2;
}

/** Return boundary times given per-sample distances. */
export function boundariesFromDistances(times: number[], dists: number[], minThreshold = 0.25): number[] {
  if (!dists.length) return [];
  const mean = dists.reduce((a, b) => a + b, 0) / dists.length;
  const sd = Math.sqrt(dists.reduce((a, b) => a + (b - mean) ** 2, 0) / dists.length);
  // adaptive for gradual/noisy footage, but a hard cut (distance >= 0.5) always counts
  const thr = Math.max(minThreshold, Math.min(mean + 2.5 * sd, 0.5));
  const out: number[] = [];
  dists.forEach((d, i) => { if (d >= thr) out.push(times[i + 1]); });
  return out;
}

export interface Shot { start: number; end: number }

export async function detectShots(grabber: FrameGrabber, duration: number, onProgress?: (f: number) => void): Promise<Shot[]> {
  const interval = Math.max(0.5, duration / 300);
  const times: number[] = [];
  for (let t = 0; t < duration; t += interval) times.push(t);
  const hists: Float32Array[] = [];
  for (let i = 0; i < times.length; i++) {
    hists.push(histogram(await grabber.pixels(times[i])));
    onProgress?.((i + 1) / times.length);
  }
  const dists = hists.slice(1).map((h, i) => histDistance(hists[i], h));
  const cuts = boundariesFromDistances(times, dists);
  const edges = [0, ...cuts, duration];
  const shots: Shot[] = [];
  for (let i = 0; i < edges.length - 1; i++) if (edges[i + 1] - edges[i] > 0.05) shots.push({ start: edges[i], end: edges[i + 1] });
  return shots;
}

/** Candidate times for one step: the middle of each shot overlapping it (longest overlaps first), padded with evenly spaced times. */
export function candidateTimes(step: Step, shots: Shot[], max = 4, min = 3): number[] {
  const overlaps = shots
    .map((s) => ({ start: Math.max(s.start, step.start), end: Math.min(s.end, step.end) }))
    .filter((o) => o.end - o.start > 0.3)
    .sort((a, b) => b.end - b.start - (a.end - a.start))
    .slice(0, max)
    .map((o) => (o.start + o.end) / 2);
  const out = [...overlaps];
  const len = step.end - step.start;
  for (let k = 1; out.length < min && k <= min + 1; k++) {
    const t = step.start + (len * k) / (min + 1);
    if (out.every((o) => Math.abs(o - t) > len / (min + 2))) out.push(t);
  }
  return out.sort((a, b) => a - b).map((t) => Number(t.toFixed(1)));
}

/** P1.2 [model_2 select]: steps_1 + video_1 -> thumbnail_candidates_1 */
export async function selectThumbnailCandidates(
  grabber: FrameGrabber,
  duration: number,
  steps: Step[],
  onProgress?: (f: number) => void,
): Promise<{ candidates: Record<string, string[]>; frames: Frame[]; shots: Shot[] }> {
  const shots = await detectShots(grabber, duration, (f) => onProgress?.(f * 0.7));
  const candidates: Record<string, string[]> = {};
  const frames: Frame[] = [];
  let i = 0;
  for (const step of steps) {
    candidates[step.id] = [];
    for (const t of candidateTimes(step, shots)) {
      const f = await grabber.grab(t);
      frames.push(f);
      candidates[step.id].push(f.key);
    }
    onProgress?.(0.7 + (0.3 * ++i) / steps.length);
  }
  return { candidates, frames, shots };
}
