// Deterministic tool steps from the design (tool_1, tool_2, tool_3). tool_4 is the client canvas.
import sharp from 'sharp';
import path from 'node:path';
import type { Arrangement, Box, ImagePatch, Layout, Segment } from '../shared/types.ts';

const REGION_NAMES = [
  ['top-left', 'top-center', 'top-right'],
  ['middle-left', 'center', 'middle-right'],
  ['bottom-left', 'bottom-center', 'bottom-right'],
];

/** tool_1 decompose: split the reference image into a 3×3 grid of patches. */
export async function tool1Decompose(imagePath: string, urlPrefix: string): Promise<ImagePatch[]> {
  const meta = await sharp(imagePath).metadata();
  const W = meta.width!;
  const H = meta.height!;
  const dir = path.dirname(imagePath);
  const patches: ImagePatch[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const left = Math.floor((c * W) / 3);
      const top = Math.floor((r * H) / 3);
      const width = Math.floor(((c + 1) * W) / 3) - left;
      const height = Math.floor(((r + 1) * H) / 3) - top;
      const file = `patch_${r}_${c}.png`;
      const out = path.join(dir, file);
      await sharp(imagePath).extract({ left, top, width, height }).png().toFile(out);
      patches.push({ region: REGION_NAMES[r][c], row: r, col: c, path: out, url: `${urlPrefix}/${file}` });
    }
  }
  return patches;
}

export function clampBox(b: Box): Box {
  const x = Math.min(Math.max(b.x, 0), 1);
  const y = Math.min(Math.max(b.y, 0), 1);
  const w = Math.min(Math.max(b.w, 0), 1 - x);
  const h = Math.min(Math.max(b.h, 0), 1 - y);
  return { x, y, w, h };
}

export function iou(a: Box, b: Box): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  const union = a.w * a.h + b.w * b.h - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * tool_2 extract: select prominent segments and extract the bounding-box arrangement.
 * Keeps segments between 1.5% and 90% of the image area, ranks by area × prominence,
 * suppresses near-duplicates (IoU > 0.6) and keeps at most 5 boxes.
 */
export function tool2Extract(segments: Segment[], referenceId: string, aspect: number): Arrangement {
  const candidates = segments
    .map((s) => ({ ...s, box: clampBox(s.box) }))
    .filter((s) => {
      const a = s.box.w * s.box.h;
      return a >= 0.015 && a <= 0.9;
    })
    .sort((a, b) => b.box.w * b.box.h * (0.5 + b.prominence) - a.box.w * a.box.h * (0.5 + a.prominence));
  const kept: typeof candidates = [];
  for (const s of candidates) {
    if (kept.length >= 5) break;
    if (kept.every((k) => iou(k.box, s.box) <= 0.6)) kept.push(s);
  }
  return { referenceId, aspect, boxes: kept.map((s) => ({ ...s.box, sourceLabel: s.label })) };
}

/** Small deterministic PRNG so layout variation is reproducible per seed. */
export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Similarity of two layouts with the same number of boxes: mean IoU of corresponding boxes. */
export function layoutSimilarity(a: Box[], b: Box[]): number {
  if (!a.length) return 0;
  return a.reduce((s, box, i) => s + iou(box, b[i]), 0) / a.length;
}

/**
 * tool_3 expand: vary the selected arrangement's bounding boxes and rank the variants by
 * similarity to the original. Variants are jittered (position ±12%, scale 0.75–1.25),
 * optionally mirrored horizontally, and optionally have two boxes swap positions.
 * Near-identical (similarity > 0.95) and near-duplicate variants are dropped.
 */
export function tool3Expand(arrangement: Arrangement, count = 20, seed = 7): Layout[] {
  const rand = mulberry32(seed);
  const original: Box[] = arrangement.boxes.map(({ x, y, w, h }) => ({ x, y, w, h }));
  const pool: Box[][] = [];
  for (let i = 0; i < count * 6; i++) {
    let boxes = original.map((b) => {
      const s = 0.75 + rand() * 0.5;
      const w = Math.min(b.w * s, 1);
      const h = Math.min(b.h * s, 1);
      const cx = b.x + b.w / 2 + (rand() - 0.5) * 0.24;
      const cy = b.y + b.h / 2 + (rand() - 0.5) * 0.24;
      return clampBox({ x: Math.min(Math.max(cx - w / 2, 0), 1 - w), y: Math.min(Math.max(cy - h / 2, 0), 1 - h), w, h });
    });
    if (rand() < 0.3) boxes = boxes.map((b) => ({ ...b, x: 1 - b.x - b.w }));
    if (boxes.length > 1 && rand() < 0.25) {
      const a = Math.floor(rand() * boxes.length);
      const c = (a + 1 + Math.floor(rand() * (boxes.length - 1))) % boxes.length;
      const A = boxes[a];
      const C = boxes[c];
      boxes[a] = clampBox({ x: C.x + C.w / 2 - A.w / 2, y: C.y + C.h / 2 - A.h / 2, w: A.w, h: A.h });
      boxes[c] = clampBox({ x: A.x + A.w / 2 - C.w / 2, y: A.y + A.h / 2 - C.h / 2, w: C.w, h: C.h });
    }
    pool.push(boxes);
  }
  const ranked = pool
    .map((boxes) => ({ boxes, similarity: layoutSimilarity(original, boxes) }))
    .filter((v) => v.similarity <= 0.95)
    .sort((a, b) => b.similarity - a.similarity);
  const out: Layout[] = [];
  for (const v of ranked) {
    if (out.length >= count) break;
    if (out.every((o) => layoutSimilarity(o.boxes, v.boxes) < 0.9)) {
      out.push({ index: out.length, similarity: Number(v.similarity.toFixed(3)), boxes: v.boxes });
    }
  }
  return out;
}

/**
 * tool_3 select: pick `n` alternate layouts from the ranked variants, skipping ones already used,
 * preferring the highest-ranked layouts that differ from each other.
 */
export function tool3Select(variants: Layout[], used: number[], n = 5): Layout[] {
  const available = variants.filter((v) => !used.includes(v.index));
  const chosen: Layout[] = [];
  for (const v of available) {
    if (chosen.length >= n) break;
    if (chosen.every((c) => layoutSimilarity(c.boxes, v.boxes) < 0.75)) chosen.push(v);
  }
  for (const v of available) {
    if (chosen.length >= n) break;
    if (!chosen.includes(v)) chosen.push(v);
  }
  return chosen;
}
