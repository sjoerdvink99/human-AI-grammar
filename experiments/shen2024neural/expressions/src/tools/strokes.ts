// Deterministic tool steps over strokes, boxes and segments (pure functions, unit-tested).
import type { Box, PlacedStroke, Pt } from '../state/types';

export function pointsBBox(points: Pt[]): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

const overlaps = (a: Box, b: Box, gap: number) =>
  a.x - gap <= b.x + b.w && b.x - gap <= a.x + a.w && a.y - gap <= b.y + b.h && b.y - gap <= a.y + a.h;

/** P7 [tool decompose]: sketch_2 -> (stroke_groups_1)*. Single-linkage clustering of strokes whose boxes lie within `gap` (uv units). */
export function groupStrokes(strokes: PlacedStroke[], gap = 0.04): PlacedStroke[][] {
  const boxes = strokes.map((s) => pointsBBox(s.points));
  const parent = strokes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < strokes.length; i++)
    for (let j = i + 1; j < strokes.length; j++)
      if (overlaps(boxes[i], boxes[j], gap)) parent[find(i)] = find(j);
  const groups = new Map<number, PlacedStroke[]>();
  strokes.forEach((s, i) => {
    const r = find(i);
    groups.set(r, [...(groups.get(r) ?? []), s]);
  });
  return [...groups.values()];
}

/** P7 [tool translate]: (stroke_groups_1)* -> (stroke_masks_1)*. Group boxes in image coordinates (size px square), padded. */
export function groupMasks(groups: PlacedStroke[][], size = 512, pad = 0.03): Box[] {
  return groups.map((g) => {
    const b = pointsBBox(g.flatMap((s) => s.points));
    const x = Math.max(0, b.x - pad), y = Math.max(0, b.y - pad);
    const x2 = Math.min(1, b.x + b.w + pad), y2 = Math.min(1, b.y + b.h + pad);
    return { x: x * size, y: y * size, w: (x2 - x) * size, h: (y2 - y) * size };
  });
}

export function area(b: Box) { return Math.max(0, b.w) * Math.max(0, b.h); }

export function intersection(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

export function iou(a: Box, b: Box): number {
  const i = intersection(a, b);
  const u = area(a) + area(b) - i;
  return u > 0 ? i / u : 0;
}

export interface SegmentBox { box: number; bbox: Box }

/** P7 [tool match]: stroke_masks + image_segments -> (matched_segments_1)*. Greedy one-to-one matching by IoU. */
export function matchSegments<S extends SegmentBox>(masks: Box[], segments: S[], minScore = 0.05): { mask: number; segment: S }[] {
  const pairs: { mask: number; seg: number; score: number }[] = [];
  masks.forEach((m, mi) =>
    segments.forEach((s, si) => {
      const score = iou(m, s.bbox) + (s.box === mi ? 0.25 : 0);
      if (score >= minScore) pairs.push({ mask: mi, seg: si, score });
    }));
  pairs.sort((a, b) => b.score - a.score);
  const usedM = new Set<number>(), usedS = new Set<number>();
  const out: { mask: number; segment: S }[] = [];
  for (const p of pairs) {
    if (usedM.has(p.mask) || usedS.has(p.seg)) continue;
    usedM.add(p.mask); usedS.add(p.seg);
    out.push({ mask: p.mask, segment: segments[p.seg] });
  }
  return out.sort((a, b) => a.mask - b.mask);
}

/** P8/P9 [tool select]: (image_segments)* -> chosen segments: those mostly inside the selected region. */
export function chooseSegments<S extends { bbox: Box }>(region: Box, segments: S[], minInside = 0.5): S[] {
  return segments.filter((s) => area(s.bbox) > 0 && intersection(region, s.bbox) / area(s.bbox) >= minInside);
}

/** P17 [tool assign]: depth_map + layer_count -> (image_layers_1)*. Returns element indices per layer, nearest layer first. */
export function assignLayers(depths: number[], layerCount: number): number[][] {
  const n = Math.max(1, Math.round(layerCount));
  const layers: number[][] = Array.from({ length: n }, () => []);
  depths.forEach((d, k) => layers[Math.min(n - 1, Math.floor(Math.min(1, Math.max(0, d)) * n))].push(k));
  return layers;
}
