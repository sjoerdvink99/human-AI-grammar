// Validation of generative outputs (the `~` steps) and of structured model outputs.
import { ASSOCIATION_BASES, CANVAS } from '../src/types.js';
import type { Association, AssociationSettings, Box, Point } from '../src/types.js';

export class ValidationError extends Error {}
const fail = (msg: string): never => { throw new ValidationError(msg); };

export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** model_1 extract: polygon must have ≥3 points inside the image and contain (or nearly contain) the click. */
export function validatePolygon(raw: { label?: string; polygon?: Point[] }, w: number, h: number, click: Point) {
  const pts = (raw.polygon ?? []).filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
    .map((p) => ({ x: Math.min(w, Math.max(0, p.x)), y: Math.min(h, Math.max(0, p.y)) }));
  if (pts.length < 3) fail('polygon needs at least 3 points');
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const bbox = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  if (bbox.w < 4 || bbox.h < 4) fail('polygon is degenerate');
  const tol = Math.max(w, h) * 0.03;
  const nearBox = click.x >= bbox.x - tol && click.x <= bbox.x + bbox.w + tol && click.y >= bbox.y - tol && click.y <= bbox.y + bbox.h + tol;
  if (!pointInPolygon(click, pts) && !nearBox) fail(`polygon does not contain the clicked point (${Math.round(click.x)}, ${Math.round(click.y)})`);
  return { polygon: pts, bbox, label: (raw.label ?? 'object').trim() || 'object' };
}

/** Associations must have a concept, a basis from the fixed set, and respect association_settings.basis. */
export function validateAssociations(raw: { associations?: Partial<Association>[] }, settings: Pick<AssociationSettings, 'basis'>, prefix: string, min: number): Association[] {
  const seen = new Set<string>();
  const out: Association[] = [];
  for (const a of raw.associations ?? []) {
    const concept = (a.concept ?? '').trim();
    if (!concept || seen.has(concept.toLowerCase())) continue;
    if (!ASSOCIATION_BASES.includes(a.basis as never)) continue;
    if (settings.basis !== 'any' && a.basis !== settings.basis) continue;
    seen.add(concept.toLowerCase());
    out.push({ id: `${prefix}${out.length + 1}`, concept, basis: a.basis as Association['basis'], rationale: (a.rationale ?? '').trim() });
  }
  if (out.length < min) fail(`only ${out.length} valid associations (need ${min}); each needs a unique concept and basis ${settings.basis === 'any' ? 'in ' + ASSOCIATION_BASES.join('/') : '= ' + settings.basis}`);
  return out;
}

/** model_2 select: keep only ids that exist, unique, at most `count`, in returned order. */
export function validateSelection(raw: { keep?: { id: string; score?: number; reason?: string }[] }, items: Association[], count: number): Association[] {
  const byId = new Map(items.map((a) => [a.id, a]));
  const out: Association[] = [];
  for (const k of raw.keep ?? []) {
    const a = byId.get(k.id);
    if (!a || out.some((o) => o.id === a.id)) continue;
    out.push({ ...a, score: typeof k.score === 'number' ? Math.max(0, Math.min(10, k.score)) : undefined, reason: k.reason });
    if (out.length >= count) break;
  }
  if (out.length === 0) fail('no valid ids selected');
  return out;
}

export function validateTexts(raw: { items?: string[] }, min: number, max: number, maxLen = 600): string[] {
  const out = [...new Set((raw.items ?? []).map((s) => (s ?? '').trim()).filter(Boolean))].map((s) => s.slice(0, maxLen));
  if (out.length < min) fail(`expected at least ${min} items, got ${out.length}`);
  return out.slice(0, max);
}

export function validateVectors(raw: { vectors?: number[][] }, n: number, dim: number): number[][] {
  const v = raw.vectors ?? [];
  if (v.length !== n) fail(`expected ${n} vectors, got ${v.length}`);
  return v.map((vec, i) => {
    if (!Array.isArray(vec) || vec.length !== dim) fail(`vector ${i} must have ${dim} numbers`);
    return vec.map((x) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0));
  });
}

/** model_2 layout: one box per chosen element, clamped into the canvas; the found-object box is kept fixed. */
export function validateLayout(raw: { boxes?: { label: string; x: number; y: number; w: number; h: number }[] }, elements: string[], objectBox: Box): Box[] {
  const boxes: Box[] = [objectBox];
  const lower = (s: string) => s.trim().toLowerCase();
  for (const [i, el] of elements.entries()) {
    const b = (raw.boxes ?? []).find((r) => lower(r.label ?? '') === lower(el)) ?? (raw.boxes ?? [])[i];
    if (!b) fail(`missing box for element "${el}"`);
    const w = Math.max(16, Math.min(CANVAS, Number(b.w) || 0));
    const h = Math.max(16, Math.min(CANVAS, Number(b.h) || 0));
    const x = Math.max(0, Math.min(CANVAS - w, Number(b.x) || 0));
    const y = Math.max(0, Math.min(CANVAS - h, Number(b.y) || 0));
    boxes.push({ id: `el${i + 1}`, label: el, x, y, w, h });
  }
  return boxes;
}

/** Generated SVG must be a single well-formed-looking <svg> without scripts, event handlers, or external refs. */
export function sanitizeSvg(svgRaw: string): string {
  let svg = (svgRaw ?? '').trim();
  const start = svg.indexOf('<svg');
  const end = svg.lastIndexOf('</svg>');
  if (start < 0 || end < 0) fail('output is not an <svg> document');
  svg = svg.slice(start, end + 6);
  svg = svg.replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/(href\s*=\s*)("(?!#)[^"]*"|'(?!#)[^']*')/gi, '$1"#"');
  if (!/xmlns=/.test(svg.slice(0, 300))) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  if (!/viewBox=/.test(svg.slice(0, 300))) svg = svg.replace('<svg', `<svg viewBox="0 0 ${CANVAS} ${CANVAS}"`);
  const shapes = (svg.match(/<(path|rect|circle|ellipse|line|polyline|polygon)\b/g) ?? []).length;
  if (shapes < 3) fail('svg has too few shapes to be an image');
  return svg;
}
