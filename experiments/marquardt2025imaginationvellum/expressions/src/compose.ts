// Deterministic tool steps: extract / compose / translate. Named after the design's representations.
import {
  angularityAt, bbox, center, dist, inRect, intersects, pathLength, pointsToPath, samplePath, tagWeightsAt,
  type PathSample,
} from './geometry.ts';
import { nestSvg } from './svgutil.ts';
import type {
  Board, GenerationRequest, LensRequest, LocalTag, Point, PromptRequest, Rect, RedrawRequest, RemixRequest,
  Sketch, Stroke, Style, StyleRequest, TagWeight, TransformRequest, VariationRequest,
} from './types.ts';

export type SvgPool = Record<string, string>;

function strokesToSvg(strokes: Stroke[], toLocal: (p: Point) => Point, scale: number, color?: string): string {
  return strokes
    .map((s) => `<path d="${pointsToPath(s.points.map(toLocal))}" fill="none" stroke="${color ?? s.color}" stroke-width="${(s.width * scale).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join('');
}

// ---------- P2: tool compose → generation_request ----------
export function strokesInRect(board: Board, rect: Rect): Stroke[] {
  return board.strokes.filter((s) => s.points.some((p) => inRect(p, rect)));
}

export function composeGenerationRequest(board: Board, source_selection: Rect, style_choice: Style): GenerationRequest {
  const strokes = strokesInRect(board, source_selection);
  if (!strokes.length) throw new Error('Draw some strokes inside the region first.');
  const aspect = source_selection.w / Math.max(1, source_selection.h);
  const scale = 256 / source_selection.w;
  const h = Math.round(256 / Math.max(0.25, Math.min(4, aspect)));
  const toLocal = (p: Point) => ({ x: (p.x - source_selection.x) * scale, y: (p.y - source_selection.y) * (h / source_selection.h) });
  const strokesSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 ${h}">${strokesToSvg(strokes, toLocal, scale, '#222')}</svg>`;
  return { style: style_choice, strokesSvg, aspect };
}

// ---------- P3: tool extract → tag_weights*, tool compose → stroke_prompts* ----------
export interface WeightedSample extends PathSample { weights: TagWeight[] }

export function extractTagWeights(semantic_path: Point[], local_tags: LocalTag[], n: number): WeightedSample[] {
  return samplePath(semantic_path, n).map((s) => ({ ...s, weights: tagWeightsAt(s.p, local_tags) }));
}

export function composeStrokePrompts(global_tags: string[], tag_weights: WeightedSample[]): PromptRequest[] {
  return tag_weights.map((s) => ({
    prompt: [
      s.weights.length
        ? `Weighted concepts at this point: ${s.weights.map((w) => `${w.tag} ${Math.round(w.weight * 100)}%`).join(', ')}.`
        : 'No local concepts near this point.',
      `Global concepts for the whole canvas: ${global_tags.length ? global_tags.join(', ') : '(none)'}.`,
      `Position along the path: ${Math.round(s.t * 100)}%.`,
    ].join('\n'),
  }));
}

// ---------- selection → one source SVG (used by P4/P5/P6) ----------
export function selectionSvg(sketches: Sketch[], svgs: SvgPool): { svg: string; box: Rect } {
  const ready = sketches.filter((s) => s.svgId && svgs[s.svgId]);
  if (!ready.length) throw new Error('Select at least one finished sketch first.');
  if (ready.length === 1) {
    const s = ready[0];
    return { svg: svgs[s.svgId!], box: { x: s.x, y: s.y, w: s.w, h: s.h } };
  }
  const box = bbox(ready.flatMap((s) => [{ x: s.x, y: s.y }, { x: s.x + s.w, y: s.y + s.h }]));
  const scale = 256 / Math.max(box.w, box.h);
  const vw = Math.round(box.w * scale), vh = Math.round(box.h * scale);
  const inner = ready
    .map((s) => nestSvg(svgs[s.svgId!], { x: (s.x - box.x) * scale, y: (s.y - box.y) * scale, w: s.w * scale, h: s.h * scale }))
    .join('');
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}">${inner}</svg>`, box };
}

// ---------- P4: tool compose → transform_requests* ----------
export function composeTransformRequests(
  sourceSvg: string, transform_path: Point[], board: Board, n: number,
): { samples: WeightedSample[]; requests: TransformRequest[] } {
  const samples = samplePath(transform_path, n, true).map((s) => ({ ...s, weights: tagWeightsAt(s.p, board.localTags) }));
  return {
    samples,
    requests: samples.map((s) => ({ sourceSvg, targets: s.weights, globalTags: board.globalTags, progress: s.t })),
  };
}

// ---------- P5: tool translate → variation_requests* ----------
export const VARIATION_REACH = 600; // canvas px at which variation degree reaches 100%

export function translateVariationPath(sourceSvg: string, sourceBox: Rect, variation_path: Point[], n: number) {
  const c = center(sourceBox);
  const samples = samplePath(variation_path, n, true);
  const requests: VariationRequest[] = samples.map((s, index) => ({
    sourceSvg, index, degree: Math.min(1, Math.max(0.05, dist(c, s.p) / VARIATION_REACH)),
  }));
  return { samples, requests };
}

// ---------- P6: tool translate → style_requests* ----------
export const STYLE_REACH = 300; // vertical px for full density change

export function translateStylePath(sourceSvg: string, style_path: Point[], n: number) {
  const samples = samplePath(style_path, n, true);
  const start = style_path[0];
  const requests: StyleRequest[] = samples.map((s) => ({
    sourceSvg,
    angularity: +angularityAt(style_path, s.i).toFixed(2),
    // Drawing downward = denser/heavier, upward = sparser/lighter.
    density: +Math.max(-1, Math.min(1, (s.p.y - start.y) / STYLE_REACH)).toFixed(2),
    intensity: +s.t.toFixed(2),
  }));
  return { samples, requests };
}

// ---------- P7: tool compose → stamp_prompt ----------
export function composeStampPrompt(board: Board, stamp_position: Point): { weights: TagWeight[]; request: PromptRequest } {
  const weights = tagWeightsAt(stamp_position, board.localTags);
  const prompt = [
    weights.length ? `Concepts at this spot (by proximity): ${weights.map((w) => `${w.tag} ${Math.round(w.weight * 100)}%`).join(', ')}.` : '',
    `Global concepts for the whole canvas: ${board.globalTags.length ? board.globalTags.join(', ') : '(none)'}.`,
  ].filter(Boolean).join('\n');
  if (!weights.length && !board.globalTags.length) throw new Error('Add global or local tags before stamping.');
  return { weights, request: { prompt } };
}

// ---------- P8: tool compose → lens_request ----------
export function regionSvg(board: Board, rect: Rect, svgs: SvgPool): string {
  const scale = 256 / Math.max(rect.w, rect.h);
  const vw = Math.round(rect.w * scale), vh = Math.round(rect.h * scale);
  const toLocal = (p: Point) => ({ x: (p.x - rect.x) * scale, y: (p.y - rect.y) * scale });
  const strokes = strokesToSvg(board.strokes.filter((s) => s.points.some((p) => inRect(p, rect))), toLocal, scale);
  const sketches = board.sketches
    .filter((s) => s.svgId && svgs[s.svgId] && intersects(rect, s))
    .map((s) => nestSvg(svgs[s.svgId!], { x: (s.x - rect.x) * scale, y: (s.y - rect.y) * scale, w: s.w * scale, h: s.h * scale }))
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${vw} ${vh}">${sketches}${strokes}</svg>`;
}

export function composeLensRequest(board: Board, lens_region: Rect, svgs: SvgPool): LensRequest {
  const margin = Math.max(lens_region.w, lens_region.h) * 0.5;
  const near: Rect = { x: lens_region.x - margin, y: lens_region.y - margin, w: lens_region.w + 2 * margin, h: lens_region.h + 2 * margin };
  const where = (t: LocalTag) => {
    if (!inRect(t, lens_region)) return 'just outside the region';
    const fx = (t.x - lens_region.x) / lens_region.w, fy = (t.y - lens_region.y) / lens_region.h;
    const h = fx < 0.33 ? 'left' : fx > 0.66 ? 'right' : 'center';
    const v = fy < 0.33 ? 'top' : fy > 0.66 ? 'bottom' : 'middle';
    return `${v}-${h} of the region`;
  };
  const content = regionSvg(board, lens_region, svgs);
  if (!/<(path|svg x)/.test(content.slice(20))) throw new Error('The lens region is empty.');
  return {
    regionSvg: content,
    globalTags: board.globalTags,
    localTags: board.localTags.filter((t) => inRect(t, near)).map((t) => ({ text: t.text, where: where(t) })),
  };
}

// ---------- P9: human compose → composite, tool compose → remix_request ----------
export interface Part { id: string; sketchId: string; crop: Rect /* fractions 0..1 of the sketch box */ }
export interface PlacedPart extends Part { x: number; y: number; w: number; h: number }

export const COMPOSER_SIZE = 400;

export function composeComposite(placed: PlacedPart[], svgs: SvgPool, sketches: Record<string, Sketch>): string {
  const inner = placed
    .map((p) => {
      const s = sketches[p.sketchId];
      const svg = s?.svgId ? svgs[s.svgId] : undefined;
      return svg ? nestSvg(svg, p, p.crop) : '';
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${COMPOSER_SIZE} ${COMPOSER_SIZE}">${inner}</svg>`;
}

export function composeRemixRequest(composite: string, partCount: number): RemixRequest {
  return { compositeSvg: composite, partCount };
}

// ---------- P10: tool compose → redraw_request ----------
/** generated_sketch_2 = the sketch plus the person's overlay strokes (in viewBox coordinates). */
export function composeEditedSketch(svg: string, overlay: Point[][], vb: [number, number, number, number]): string {
  const width = Math.max(vb[2], vb[3]) / 128;
  const paths = overlay
    .map((pts) => `<path d="${pointsToPath(pts)}" fill="none" stroke="#1e6bff" stroke-width="${width.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join('');
  const end = svg.toLowerCase().lastIndexOf('</svg>');
  return svg.slice(0, end) + paths + '</svg>';
}

export function composeRedrawRequest(generated_sketch_2: string): RedrawRequest {
  return { editedSvg: generated_sketch_2 };
}

export const pathSpan = pathLength;
