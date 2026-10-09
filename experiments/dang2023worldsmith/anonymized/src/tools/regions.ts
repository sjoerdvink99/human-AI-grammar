// [tool translate] for spatial selections: drawn rectangles (r9*, r20, r25) -> model-readable region specs (r10*, r27).
import type { LayoutItem, Rect, RegionSpec } from '../../shared/types.ts';
import { SIZE } from '../../shared/svg.ts';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Normalize a rect to integer 0..512 image coordinates. */
export function normalizeRect(r: Rect): Rect {
  const x1 = clamp(Math.min(r.x, r.x + r.w), 0, SIZE);
  const y1 = clamp(Math.min(r.y, r.y + r.h), 0, SIZE);
  const x2 = clamp(Math.max(r.x, r.x + r.w), 0, SIZE);
  const y2 = clamp(Math.max(r.y, r.y + r.h), 0, SIZE);
  return { x: Math.round(x1), y: Math.round(y1), w: Math.round(x2 - x1), h: Math.round(y2 - y1) };
}

/** Plain-language location of a box, e.g. "upper-left, about 12% of the image". */
export function describeLocation(r: Rect): string {
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  const v = cy < SIZE / 3 ? 'upper' : cy > (2 * SIZE) / 3 ? 'lower' : 'middle';
  const h = cx < SIZE / 3 ? 'left' : cx > (2 * SIZE) / 3 ? 'right' : 'center';
  const where = v === 'middle' && h === 'center' ? 'center' : `${v}-${h}`;
  const pct = Math.round(((r.w * r.h) / (SIZE * SIZE)) * 100);
  return `${where}, about ${pct}% of the image`;
}

/** P4 [tool translate]: r8* instructions + r9* rectangles -> r10* region specs. Pairs by index. */
export function translateRegions(instructions: string[], rects: Rect[]): RegionSpec[] {
  const n = Math.min(instructions.length, rects.length);
  const out: RegionSpec[] = [];
  for (let i = 0; i < n; i++) {
    const box = normalizeRect(rects[i]);
    if (box.w < 2 || box.h < 2) continue;
    out.push({ index: i, instruction: instructions[i].trim(), box, location: describeLocation(box) });
  }
  return out;
}

/** P9/P10 [tool translate]: r25 layout -> r27 layout spec (one per element, in stacking order). */
export function translateLayout(layout: LayoutItem[]): RegionSpec[] {
  return layout.map((item, i) => {
    const box = normalizeRect(item.box);
    return {
      index: i,
      instruction: item.note.trim() ? `place ${item.note.trim()} here` : `place element ${i + 1} here`,
      box,
      location: describeLocation(box),
    };
  });
}
