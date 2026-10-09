// Deterministic "tool" steps of the design: spatial prompting and request construction.
// Pure functions only (no DOM, no network) so they can be unit-tested.
import type { CanvasItem, GenRequest, GlobalTag, Point, Rect, StyleChoice, TagItem } from './types.ts';
import type { ControlType, Fidelity } from '../shared/types.ts';

export const TAG_SIGMA = 220; // px, Gaussian falloff of local tag influence
export const MIN_TAG_WEIGHT = 0.05;
export const DIVERGENCE_DISTANCE = 600; // px at which variation/style mapping saturates

// ------------------------------------------------------------------ geometry

export function pathLength(path: Point[]): number {
  let len = 0;
  for (let i = 1; i < path.length; i++) len += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
  return len;
}

/** Number of generation positions for a path: one per ~160 px, 3..6. */
export function sampleCount(path: Point[]): number {
  return Math.max(3, Math.min(6, Math.round(pathLength(path) / 160)));
}

/** Evenly spaced points along the path by arc length (first and last included). */
export function samplePath(path: Point[], n = sampleCount(path)): Point[] {
  if (path.length === 0) return [];
  if (path.length === 1 || n === 1) return [path[0]];
  const total = pathLength(path);
  if (total === 0) return Array.from({ length: n }, () => path[0]);
  const out: Point[] = [];
  let seg = 1;
  let acc = 0;
  for (let k = 0; k < n; k++) {
    const target = (total * k) / (n - 1);
    while (seg < path.length - 1 && acc + dist(path[seg - 1], path[seg]) < target) {
      acc += dist(path[seg - 1], path[seg]);
      seg++;
    }
    const a = path[seg - 1];
    const b = path[seg];
    const l = dist(a, b) || 1;
    const t = Math.max(0, Math.min(1, (target - acc) / l));
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

export function dist(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function center(r: Rect): Point {
  return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
}

/** Distance from a point to a rectangle (0 when inside). */
export function distToRect(p: Point, r: Rect): number {
  const dx = Math.max(r.x - p.x, 0, p.x - (r.x + r.w));
  const dy = Math.max(r.y - p.y, 0, p.y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

export function bbox(rects: Rect[]): Rect {
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.w));
  const y1 = Math.max(...rects.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// ------------------------------------------------------------------ tag weights (process 3 tool extract)

/** tag_weights: one entry per contributing tag at a position */
export interface TagWeight {
  text: string;
  weight: number;
  global: boolean;
  tagId?: string;
}

/**
 * Distance-based tag weights for each position. Global tags always weigh 1.
 * Local tags get a Gaussian falloff by distance to the tag's centre, are dropped below
 * MIN_TAG_WEIGHT, and are normalized to sum to 1 at each position.
 */
export function computeTagWeights(points: Point[], localTags: TagItem[], globalTags: GlobalTag[]): TagWeight[][] {
  return points.map((p) => {
    const raw = localTags
      .filter((t) => t.text.trim())
      .map((t) => {
        const d = dist(p, center(t));
        return { tag: t, w: Math.exp(-(d * d) / (2 * TAG_SIGMA * TAG_SIGMA)) };
      })
      .filter((x) => x.w >= MIN_TAG_WEIGHT);
    const sum = raw.reduce((s, x) => s + x.w, 0);
    const local: TagWeight[] = raw
      .map((x) => ({ text: x.tag.text.trim(), weight: x.w / sum, global: false, tagId: x.tag.id }))
      .sort((a, b) => b.weight - a.weight);
    const global: TagWeight[] = globalTags
      .filter((g) => g.text.trim())
      .map((g) => ({ text: g.text.trim(), weight: 1, global: true }));
    return [...global, ...local];
  });
}

// ------------------------------------------------------------------ prompts (tool compose)

/** Weighted prompt text, e.g. "minimal, lamp, (mushroom:0.70), (jellyfish:0.30)". */
export function weightsToPrompt(weights: TagWeight[]): string {
  return weights
    .map((w) => (w.global ? w.text : `(${w.text}:${w.weight.toFixed(2)})`))
    .join(', ');
}

/** stroke_prompts: one prompt per position along the semantic path. */
export function composeStrokePrompts(weights: TagWeight[][]): string[] {
  return weights.map(weightsToPrompt);
}

/** stamp_prompt: global tags + proximity-weighted local tags at the stamp position. */
export function composeStampPrompt(pos: Point, localTags: TagItem[], globalTags: GlobalTag[]) {
  const weights = computeTagWeights([pos], localTags, globalTags)[0];
  return { prompt: weightsToPrompt(weights), weights };
}

// ------------------------------------------------------------------ request records

export interface SourceContent {
  png: string;
  svg?: string;
}

/** generation_request (process 2): selection + style. */
export function buildGenerationRequest(source: SourceContent, style: StyleChoice): GenRequest {
  return { op: 'generate', kind: 'select-generate', prompt: '', style, sourceImage: source.png, sourceSvg: source.svg };
}

/** Semantic path (process 3): one generate request per stroke prompt. */
export function buildSemanticRequests(prompts: string[]): GenRequest[] {
  return prompts.map((prompt) => ({ op: 'generate', kind: 'semantic', prompt }));
}

/** transform_requests (process 4): spatially weighted prompts with scribble structure guidance. */
export function buildTransformRequests(source: SourceContent, weights: TagWeight[][]): GenRequest[] {
  return weights.map((w) => ({
    op: 'modify',
    kind: 'transform',
    prompt: weightsToPrompt(w),
    sourceImage: source.png,
    sourceSvg: source.svg,
    control: { type: 'scribble', weight: 0.85 },
  }));
}

/** Normalized distance 0..1 from a path position to the selected source. */
export function normalizedDistance(p: Point, source: Rect): number {
  return Math.max(0, Math.min(1, distToRect(p, source) / DIVERGENCE_DISTANCE));
}

export interface VariationParams {
  divergence: number;
  control: { type: ControlType; weight: number };
  guidanceScale: number;
}

/** Process 5 tool translate: distance → ControlNet choice and weight, and guidance scale. */
export function mapVariation(d: number): VariationParams {
  const type: ControlType = d < 1 / 3 ? 'lineart' : d < 2 / 3 ? 'scribble' : 'none';
  const weight = type === 'none' ? 0 : +(1 - 0.85 * d).toFixed(2);
  const guidanceScale = +(13 - 10 * d).toFixed(1);
  return { divergence: +d.toFixed(2), control: { type, weight }, guidanceScale };
}

/** variation_requests (process 5). */
export function buildVariationRequests(source: SourceContent, sourceRect: Rect, points: Point[]): GenRequest[] {
  return points.map((p) => {
    const v = mapVariation(normalizedDistance(p, sourceRect));
    return {
      op: 'modify',
      kind: 'variation',
      prompt: `design variation, divergence ${Math.round(v.divergence * 100)}%`,
      sourceImage: source.png,
      sourceSvg: source.svg,
      control: v.control,
      guidanceScale: v.guidanceScale,
    };
  });
}

/** Process 6 tool translate: distance → style fidelity (near = high). */
export function mapFidelity(d: number): Fidelity {
  return d < 1 / 3 ? 'high' : d < 2 / 3 ? 'medium' : 'low';
}

/**
 * style_requests (process 6). The selected item is the style reference. The content for each
 * position is the canvas content under that position, or the reference itself when nothing is there.
 */
export function buildStyleRequests(
  reference: SourceContent,
  referenceRect: Rect,
  points: Point[],
  contentAt: (SourceContent | null)[],
): GenRequest[] {
  return points.map((p, i) => {
    const fidelity = mapFidelity(normalizedDistance(p, referenceRect));
    const content = contentAt[i];
    return {
      op: 'modify',
      kind: 'style',
      prompt: content
        ? `restyle the source content, fidelity ${fidelity}`
        : `a new design of the same subject as the style reference, fidelity ${fidelity}`,
      sourceImage: content?.png ?? reference.png,
      sourceSvg: content?.svg,
      styleImage: reference.png,
      fidelity,
    };
  });
}

/** stamp_prompt → request (process 7). */
export function buildStampRequest(prompt: string): GenRequest {
  return { op: 'generate', kind: 'stamp', prompt };
}

/** lens_request (process 8): covered content + nearby intent tags. */
export function buildLensRequest(covered: SourceContent, weights: TagWeight[]): GenRequest {
  return { op: 'modify', kind: 'lens', prompt: weightsToPrompt(weights), sourceImage: covered.png };
}

/** remix_request (process 9): guided by the collage only. */
export function buildRemixRequest(compositePng: string): GenRequest {
  return { op: 'modify', kind: 'remix', prompt: '', sourceImage: compositePng };
}

/** redraw_request (process 10): the user's drawn-over sketch. */
export function buildRedrawRequest(drawnOverPng: string, svg?: string): GenRequest {
  return { op: 'modify', kind: 'redraw', prompt: '', sourceImage: drawnOverPng, sourceSvg: svg };
}

// ------------------------------------------------------------------ placement (tool compose)

export const SKETCH_SIZE = 180;

export function rectAround(p: Point, size = SKETCH_SIZE): Rect {
  return { x: p.x - size / 2, y: p.y - size / 2, w: size, h: size };
}

export function localTagsOf(items: CanvasItem[]): TagItem[] {
  return items.filter((i): i is TagItem => i.kind === 'tag');
}
