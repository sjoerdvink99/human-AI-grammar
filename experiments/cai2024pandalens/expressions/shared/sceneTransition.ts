// tool_3 extract: deterministic scene-transition detection between two viewfinder frames.
import type { SceneTransition } from './types.ts';

export interface FrameSignature {
  hist: number[]; // 64-bin normalised colour histogram (4x4x4 RGB)
  thumb: number[]; // 8x6 grayscale thumbnail, 0..1
}

/** Build a signature from RGBA pixels (e.g. ImageData.data). */
export function frameSignature(rgba: ArrayLike<number>, width: number, height: number): FrameSignature {
  const hist = new Array(64).fill(0);
  const tw = 8, th = 6;
  const thumbSum = new Array(tw * th).fill(0);
  const thumbCount = new Array(tw * th).fill(0);
  const n = width * height;
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    hist[(r >> 6) * 16 + (g >> 6) * 4 + (b >> 6)]++;
    const x = i % width, y = Math.floor(i / width);
    const cell = Math.min(th - 1, Math.floor((y / height) * th)) * tw + Math.min(tw - 1, Math.floor((x / width) * tw));
    thumbSum[cell] += (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    thumbCount[cell]++;
  }
  return {
    hist: hist.map((v) => v / Math.max(1, n)),
    thumb: thumbSum.map((s, i) => (thumbCount[i] ? s / thumbCount[i] : 0)),
  };
}

export const HIST_THRESHOLD = 0.35;
export const THUMB_THRESHOLD = 0.15;

export function signatureDistance(a: FrameSignature, b: FrameSignature): { hist: number; thumb: number } {
  let hist = 0;
  for (let i = 0; i < a.hist.length; i++) hist += Math.abs(a.hist[i] - b.hist[i]);
  let thumb = 0;
  for (let i = 0; i < a.thumb.length; i++) thumb += Math.abs(a.thumb[i] - b.thumb[i]);
  return { hist: hist / 2, thumb: thumb / a.thumb.length };
}

export function tool3ExtractSceneTransition(prev: FrameSignature | null, current: FrameSignature): SceneTransition {
  if (!prev) return 'new_scene';
  const d = signatureDistance(prev, current);
  return d.hist > HIST_THRESHOLD || d.thumb > THUMB_THRESHOLD ? 'new_scene' : 'same_scene';
}
