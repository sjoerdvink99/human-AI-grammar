// Deterministic tools for processes 3 and 4: tracking, consistency checking, keyframe search, interpolation.
import type { AudioClip, Box, FrameAnnotation, FrameRef } from '../types.js';
import { SILENCE } from '../types.js';

export const GRAY_W = 64;
export const GRAY_H = 36;
export const IOU_CONSISTENT = 0.5;

export function iou(a: Box | null, b: Box | null): number {
  if (!a || !b) return a === b ? 1 : 0;
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/** Track a box from one frame to the next by template matching on the low-res grayscale thumbnails. */
export function trackBox(grayA: number[], grayB: number[], box: Box, radius = 6): Box {
  const bx = Math.round(box.x * GRAY_W);
  const by = Math.round(box.y * GRAY_H);
  const bw = Math.max(2, Math.round(box.w * GRAY_W));
  const bh = Math.max(2, Math.round(box.h * GRAY_H));
  let best = { dx: 0, dy: 0, cost: Infinity };
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (bx + dx < 0 || by + dy < 0 || bx + dx + bw > GRAY_W || by + dy + bh > GRAY_H) continue;
      let cost = 0;
      for (let y = 0; y < bh; y += 1) {
        const ra = (by + y) * GRAY_W + bx;
        const rb = (by + dy + y) * GRAY_W + bx + dx;
        for (let x = 0; x < bw; x += 1) cost += Math.abs(grayA[ra + x] - grayB[rb + x]);
      }
      // Slight preference for small motion breaks ties on flat regions.
      cost = cost / (bw * bh) + 0.15 * Math.hypot(dx, dy);
      if (cost < best.cost) best = { dx, dy, cost };
    }
  }
  return clampBox({ x: box.x + best.dx / GRAY_W, y: box.y + best.dy / GRAY_H, w: box.w, h: box.h });
}

export function clampBox(b: Box): Box {
  const w = Math.min(1, Math.max(0.005, b.w));
  const h = Math.min(1, Math.max(0.005, b.h));
  return { x: Math.min(1 - w, Math.max(0, b.x)), y: Math.min(1 - h, Math.max(0, b.y)), w, h };
}

/** tool expand (process 3): predicted_annotations between keyframe `from` and frame `toIndex` (inclusive). */
export function trackBetween(frames: FrameRef[], from: FrameAnnotation, toIndex: number): FrameAnnotation[] {
  const out: FrameAnnotation[] = [];
  let box = from.box;
  for (let i = from.frameIndex + 1; i <= toIndex; i++) {
    if (box) box = trackBox(frames[i - 1].gray, frames[i].gray, box);
    out.push({ frameIndex: i, sound: from.sound, box, objectType: from.objectType, source: 'predicted', confirmed: false });
  }
  return out;
}

export type Consistency = 'consistent' | 'inconsistent';
/** tool evaluate (process 3): does the prediction agree with the annotator's label at the far keyframe? */
export function checkConsistency(predicted: FrameAnnotation, human: FrameAnnotation): Consistency {
  if (predicted.sound !== human.sound) return 'inconsistent';
  if (human.sound === SILENCE) return 'consistent';
  return iou(predicted.box, human.box) >= IOU_CONSISTENT ? 'consistent' : 'inconsistent';
}

/** Audio-visual change between frame i-1 and i, in [0, ~2]. */
export function avChange(frames: FrameRef[], clips: AudioClip[], i: number): number {
  if (i <= 0) return 0;
  const a = frames[i - 1].gray;
  const b = frames[i].gray;
  let d = 0;
  for (let k = 0; k < a.length; k++) d += Math.abs(a[k] - b[k]);
  const visual = d / a.length / 255;
  const fa = clips[i - 1].features;
  const fb = clips[i].features;
  const audio =
    Math.abs(fa.bands.low - fb.bands.low) + Math.abs(fa.bands.mid - fb.bands.mid) + Math.abs(fa.bands.high - fb.bands.high);
  return visual * 2 + audio * 0.5 + fb.onset * 0.5;
}

export interface Interval {
  from: number;
  to: number;
  consistency: Consistency;
  predicted: FrameAnnotation[];
}

/** Run tool expand + tool evaluate over every pair of adjacent keyframes. */
export function analyseIntervals(frames: FrameRef[], keyframes: FrameAnnotation[]): Interval[] {
  const ks = [...keyframes].sort((a, b) => a.frameIndex - b.frameIndex);
  const out: Interval[] = [];
  for (let k = 0; k + 1 < ks.length; k++) {
    const a = ks[k];
    const b = ks[k + 1];
    const predicted = trackBetween(frames, a, b.frameIndex);
    const atB = predicted.at(-1);
    out.push({
      from: a.frameIndex,
      to: b.frameIndex,
      consistency: atB ? checkConsistency(atB, b) : 'consistent',
      predicted: predicted.slice(0, -1),
    });
  }
  return out;
}

/**
 * tool select (process 3): next_keyframe. Video ends first so every frame lies between keyframes;
 * then, inside the first inconsistent interval, the strongest audio-visual change, falling back to
 * bisection (binary search) when no clear change point exists.
 */
export function suggestNextKeyframe(
  frames: FrameRef[], clips: AudioClip[], keyframes: FrameAnnotation[], intervals: Interval[],
): number | null {
  const n = frames.length;
  if (n === 0) return null;
  const have = new Set(keyframes.map((k) => k.frameIndex));
  if (have.size === 0) return 0;
  if (!have.has(0)) return 0;
  if (!have.has(n - 1)) return n - 1;
  for (const iv of intervals) {
    if (iv.consistency === 'consistent' || iv.to - iv.from < 2) continue;
    let bestI = -1;
    let best = 0;
    for (let i = iv.from + 1; i < iv.to; i++) {
      const c = avChange(frames, clips, i);
      if (c > best) { best = c; bestI = i; }
    }
    const mean =
      Array.from({ length: iv.to - iv.from - 1 }, (_, j) => avChange(frames, clips, iv.from + 1 + j)).reduce((s, v) => s + v, 0) /
      (iv.to - iv.from - 1);
    if (bestI >= 0 && best > 0.03 && best > 2.5 * mean) return bestI;
    return Math.floor((iv.from + iv.to) / 2);
  }
  return null;
}

/** tool expand (process 3): linear interpolation between two consistent keyframes. */
export function interpolate(a: FrameAnnotation, b: FrameAnnotation): FrameAnnotation[] {
  const out: FrameAnnotation[] = [];
  const span = b.frameIndex - a.frameIndex;
  for (let i = a.frameIndex + 1; i < b.frameIndex; i++) {
    const t = (i - a.frameIndex) / span;
    const box =
      a.box && b.box
        ? clampBox({
            x: a.box.x + t * (b.box.x - a.box.x),
            y: a.box.y + t * (b.box.y - a.box.y),
            w: a.box.w + t * (b.box.w - a.box.w),
            h: a.box.h + t * (b.box.h - a.box.h),
          })
        : null;
    out.push({ frameIndex: i, sound: a.sound, box, objectType: a.objectType, source: 'interpolated', confirmed: false });
  }
  return out;
}

/**
 * Compose frame_annotations: keyframes, then human-confirmed or edited frames, then interpolations
 * for consistent intervals. Human work is never overwritten by propagation.
 */
export function composeFrameAnnotations(
  keyframes: FrameAnnotation[], existing: FrameAnnotation[], intervals: Interval[],
): FrameAnnotation[] {
  const byFrame = new Map<number, FrameAnnotation>();
  // 1. Review edits (processes 5/6) win; 2. keyframes; 3. confirmed next-frame predictions; 4. interpolation.
  for (const e of existing) if (e.source === 'edited') byFrame.set(e.frameIndex, e);
  for (const k of keyframes) if (!byFrame.has(k.frameIndex)) byFrame.set(k.frameIndex, k);
  for (const e of existing) {
    if (e.source === 'next-frame' && e.confirmed && !byFrame.has(e.frameIndex)) byFrame.set(e.frameIndex, e);
  }
  const kmap = new Map(keyframes.map((k) => [k.frameIndex, k]));
  for (const iv of intervals) {
    if (iv.consistency !== 'consistent') continue;
    for (const f of interpolate(kmap.get(iv.from)!, kmap.get(iv.to)!)) if (!byFrame.has(f.frameIndex)) byFrame.set(f.frameIndex, f);
  }
  return [...byFrame.values()].sort((a, b) => a.frameIndex - b.frameIndex);
}

/** tool expand (process 4): predict the following frame's annotation from the current one. */
export function predictNextFrame(
  ann: FrameAnnotation, frames: FrameRef[], clips: AudioClip[],
): { annotation: FrameAnnotation; warning: string | null } | null {
  const i = ann.frameIndex + 1;
  if (i >= frames.length) return null;
  const box = ann.box ? trackBox(frames[i - 1].gray, frames[i].gray, ann.box) : null;
  const change = avChange(frames, clips, i);
  const f = clips[i].features;
  let warning: string | null = null;
  if (ann.sound !== SILENCE && f.rms < 0.01) warning = 'Audio is nearly silent here; the sound may have stopped.';
  else if (change > 0.3) warning = 'Large audio-visual change at this frame; check carefully.';
  return {
    annotation: { frameIndex: i, sound: ann.sound, box, objectType: ann.objectType, source: 'next-frame', confirmed: false },
    warning,
  };
}
