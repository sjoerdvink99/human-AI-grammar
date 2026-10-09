// tool_6: saliency-aware template selection and annotation placement optimisation.
import type { Bounds } from '../../../shared/types';
import { saliencyIn, type SaliencyMap } from './saliency';

/** salient_regions: normalised (0..1) rectangle of the dominant region */
export interface Region { x: number; y: number; w: number; h: number }

export const CAPTION_TEMPLATES = ['bottom-band', 'top-band', 'left-panel', 'right-panel'] as const;
export const MOTION_TEMPLATES = ['zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'static'] as const;
export type CaptionTemplate = (typeof CAPTION_TEMPLATES)[number];
export type MotionTemplate = (typeof MOTION_TEMPLATES)[number];

/** narrative_layouts: caption placement and animation template per illustration */
export interface NarrativeLayout {
  caption: CaptionTemplate;
  motion: MotionTemplate;
  focus: Region;
  scores: Record<string, number>;
}

/** [tool_6 extract]: dominant region = bounding box of the pixels above an adaptive threshold (5th–95th percentile). */
export function extractSalientRegion(m: SaliencyMap): Region {
  let mean = 0;
  for (const v of m.data) mean += v;
  mean /= m.data.length;
  const thr = Math.min(0.9, mean * 2);
  const xs: number[] = [], ys: number[] = [];
  for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) if (m.data[j * m.w + i] >= thr) xs.push(i), ys.push(j);
  if (xs.length < 4) return { x: 0.3, y: 0.3, w: 0.4, h: 0.4 };
  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  const q = (a: number[], p: number) => a[Math.floor(p * (a.length - 1))];
  const x1 = q(xs, 0.05) / m.w, x2 = (q(xs, 0.95) + 1) / m.w;
  const y1 = q(ys, 0.05) / m.h, y2 = (q(ys, 0.95) + 1) / m.h;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function captionRect(t: CaptionTemplate): Region {
  switch (t) {
    case 'bottom-band': return { x: 0, y: 0.72, w: 1, h: 0.28 };
    case 'top-band': return { x: 0, y: 0, w: 1, h: 0.28 };
    case 'left-panel': return { x: 0, y: 0, w: 0.36, h: 1 };
    case 'right-panel': return { x: 0.64, y: 0, w: 0.36, h: 1 };
  }
}

/** [tool_6 select]: choose caption placement + motion template from saliency and aspect ratios. */
export function selectNarrativeLayout(m: SaliencyMap, region: Region, imageAspect: number): NarrativeLayout {
  const regionAspect = (region.w * imageAspect) / Math.max(region.h, 1e-3);
  const scores: Record<string, number> = {};
  for (const t of CAPTION_TEMPLATES) {
    const r = captionRect(t);
    let cost = saliencyIn(m, r.x, r.y, r.w, r.h);
    // overlap with dominant region is the main thing to avoid
    const ox = Math.max(0, Math.min(r.x + r.w, region.x + region.w) - Math.max(r.x, region.x));
    const oy = Math.max(0, Math.min(r.y + r.h, region.y + region.h) - Math.max(r.y, region.y));
    cost += (2 * (ox * oy)) / Math.max(region.w * region.h, 1e-3);
    // tall subjects in wide frames leave room at the sides; wide subjects leave room above/below
    const side = t.endsWith('panel');
    if (side && regionAspect < 1 && imageAspect > 1.2) cost -= 0.1;
    if (!side && regionAspect >= 1) cost -= 0.1;
    if (side && imageAspect < 1.1) cost += 0.3;
    scores[t] = +cost.toFixed(3);
  }
  const caption = [...CAPTION_TEMPLATES].sort((a, b) => scores[a] - scores[b])[0];
  const area = region.w * region.h;
  const cx = region.x + region.w / 2;
  let motion: MotionTemplate;
  if (area < 0.2) motion = 'zoom-in';
  else if (imageAspect > 1.2 && Math.abs(cx - 0.5) > 0.12) motion = cx < 0.5 ? 'pan-left' : 'pan-right';
  else if (area > 0.6) motion = 'zoom-out';
  else motion = 'zoom-in';
  return { caption, motion, focus: region, scores };
}

/** annotation_layouts: one box per annotation, in stage pixels */
export interface AnnotationBox { planId: string; x: number; y: number; w: number; h: number; cost: number }

export function measureAnnotation(ctx: CanvasRenderingContext2D, text: string, maxW = 300): { lines: string[]; w: number; h: number } {
  ctx.font = '600 22px Inter, Helvetica, sans-serif';
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(t).width > maxW && cur) lines.push(cur), (cur = w);
    else cur = t;
  }
  if (cur) lines.push(cur);
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 28;
  return { lines, w, h: lines.length * 28 + 20 };
}

function overlap(a: Bounds, b: Bounds) {
  return Math.max(0, Math.min(a.x2, b.x2) - Math.max(a.x1, b.x1)) * Math.max(0, Math.min(a.y2, b.y2) - Math.max(a.y1, b.y1));
}

/**
 * [tool_6 select] for charts: search candidate boxes around each target's marks and pick the placement that balances
 * proximity (distance to target), non-occlusion (overlap with data marks and earlier annotations) and readability
 * (low saliency underneath, inside the stage).
 */
export function optimizeAnnotationLayout(
  items: { planId: string; target: Bounds; size: { w: number; h: number } }[],
  marks: Bounds[],
  saliency: SaliencyMap,
  stage: { w: number; h: number },
): AnnotationBox[] {
  const placed: AnnotationBox[] = [];
  for (const it of items) {
    const t = it.target;
    const cx = (t.x1 + t.x2) / 2, cy = (t.y1 + t.y2) / 2;
    const { w, h } = it.size;
    let best: AnnotationBox | null = null;
    for (const gap of [12, 32, 64, 110]) {
      const cands: [number, number][] = [
        [cx - w / 2, t.y1 - gap - h], [cx - w / 2, t.y2 + gap], [t.x2 + gap, cy - h / 2], [t.x1 - gap - w, cy - h / 2],
        [t.x2 + gap, t.y1 - gap - h], [t.x1 - gap - w, t.y1 - gap - h], [t.x2 + gap, t.y2 + gap], [t.x1 - gap - w, t.y2 + gap],
      ];
      for (const [x, y] of cands) {
        const box = { x1: x, y1: y, x2: x + w, y2: y + h };
        const area = w * h;
        const outside = area - Math.max(0, Math.min(box.x2, stage.w) - Math.max(box.x1, 0)) * Math.max(0, Math.min(box.y2, stage.h) - Math.max(box.y1, 0));
        const occl = marks.reduce((s, m) => s + overlap(box, m), 0) / area;
        const targetOcc = overlap(box, t) / area;
        const annOcc = placed.reduce((s, p) => s + overlap(box, { x1: p.x, y1: p.y, x2: p.x + p.w, y2: p.y + p.h }), 0) / area;
        const sal = saliencyIn(saliency, x / stage.w, y / stage.h, w / stage.w, h / stage.h);
        const dist = Math.hypot(x + w / 2 - cx, y + h / 2 - cy) / Math.hypot(stage.w, stage.h);
        const cost = 2.0 * dist + 3.0 * occl + 6.0 * targetOcc + 2.0 * annOcc + 1.0 * sal + 10 * (outside / area);
        if (!best || cost < best.cost) best = { planId: it.planId, x, y, w, h, cost: +cost.toFixed(3) };
      }
    }
    placed.push(best!);
  }
  return placed;
}
