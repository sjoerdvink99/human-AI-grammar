// Deterministic [tool …] steps of the design. Pure functions, unit-tested in tools.test.ts.
import type {
  Board, BoardElement, ElementKind, GenerateRequest, GraphNode, ImageElement, ImageOrigin,
  ModifyOperation, ModifyRequest, PaletteEntry, Point, Rect, Stroke,
} from './types.ts';
import { prefixIds, viewBoxOf } from './svg.ts';

let counter = 0;
export const newId = (p = 'el') => `${p}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

// ---------- geometry ----------
export function normRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
}
export function intersection(a: Rect, b: Rect): Rect | null {
  const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
  return x2 > x && y2 > y ? { x, y, w: x2 - x, h: y2 - y } : null;
}
export function strokesBBox(strokes: Stroke[], pad = 0): Rect | null {
  const pts = strokes.flat();
  if (!pts.length) return null;
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  return { x, y, w: Math.max(...xs) + pad - x, h: Math.max(...ys) + pad - y };
}
export function clampRect(r: Rect, board: Board): Rect {
  const x = Math.max(0, r.x), y = Math.max(0, r.y);
  return { x, y, w: Math.min(board.width, r.x + r.w) - x, h: Math.min(board.height, r.y + r.h) - y };
}

const isSvgImage = (e: BoardElement): e is ImageElement => e.kind === 'image' && e.format === 'svg';
export const currentSrc = (e: ImageElement) => e.versions[e.current];
const MODEL_ORIGINS: ImageOrigin[] = ['p2-region', 'p3-layout', 'p4-sketch-edit', 'p5-move', 'p6-resize', 'p7-sketch', 'p8-restyle', 'p9-collage'];
/** r12: the generated images on the board. */
export const isGenerated = (e: BoardElement): e is ImageElement => isSvgImage(e) && MODEL_ORIGINS.includes(e.origin);

/** Converts a board-space rect to an image element's own viewBox coordinates. */
export function toLocalRect(el: ImageElement, r: Rect): Rect {
  const vb = viewBoxOf(currentSrc(el), el.w, el.h);
  const sx = vb.w / el.w, sy = vb.h / el.h;
  return { x: vb.x + (r.x - el.x) * sx, y: vb.y + (r.y - el.y) * sy, w: r.w * sx, h: r.h * sy };
}
export function toLocalStroke(el: ImageElement, s: Stroke): Stroke {
  const vb = viewBoxOf(currentSrc(el), el.w, el.h);
  return s.map((p) => ({ x: vb.x + (p.x - el.x) * (vb.w / el.w), y: vb.y + (p.y - el.y) * (vb.h / el.h) }));
}
const vbSize = (el: ImageElement) => { const vb = viewBoxOf(currentSrc(el), el.w, el.h); return { width: Math.round(vb.w), height: Math.round(vb.h) }; };

// ---------- board composition ----------
export function boardTexts(board: Board, within?: Rect): string[] {
  return board.elements
    .filter((e) => e.kind === 'text' && (!within || intersection(e, within)))
    .map((e) => `"${(e as { text: string }).text}"`);
}

export function placeImage(board: Board, rect: Rect, svg: string, origin: ImageOrigin, prompt?: string): Board {
  const el: ImageElement = { id: newId('img'), kind: 'image', ...roundRect(rect), origin, versions: [svg], current: 0, format: 'svg', prompt };
  return { ...board, elements: [...board.elements, el] };
}
export function placeImages(board: Board, items: { rect: Rect; svg: string; prompt?: string }[], origin: ImageOrigin): Board {
  return items.reduce((b, it) => placeImage(b, it.rect, it.svg, origin, it.prompt), board);
}
/** Pushes a new version of an image (the earlier versions stay available). */
export function replaceImageVersion(board: Board, id: string, svg: string, origin?: ImageOrigin): Board {
  return {
    ...board,
    elements: board.elements.map((e) =>
      e.id === id && e.kind === 'image'
        ? { ...e, versions: [...e.versions.slice(0, e.current + 1), svg], current: e.current + 1, origin: origin ?? e.origin, caption: undefined }
        : e,
    ),
  };
}
const roundRect = (r: Rect): Rect => ({ x: Math.round(r.x), y: Math.round(r.y), w: Math.max(8, Math.round(r.w)), h: Math.max(8, Math.round(r.h)) });

// ---------- process 2 ----------
/** r1_3 + r4 + r5 → r6 */
export function composeGenerateRequest(board: Board, region: Rect, kind: ElementKind): GenerateRequest {
  const inside = boardTexts(board, region);
  const others = boardTexts(board).filter((t) => !inside.includes(t));
  const prompt = inside.length
    ? inside.join(' ')
    : `a ${kind} that suits a design board titled ${others[0] ?? '"untitled"'}`;
  return { prompt, kind, width: Math.round(region.w), height: Math.round(region.h), context: others.slice(0, 12) };
}

// ---------- process 3 ----------
export interface BoxMetrics { index: number; x: number; y: number; w: number; h: number; aspect: number; areaShare: number; position: string }
/** r9 → r10* */
export function extractBoxMetrics(board: Board, boxes: Rect[]): BoxMetrics[] {
  const total = board.width * board.height;
  return boxes.map((b, index) => {
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    const col = cx < board.width / 3 ? 'left' : cx > (2 * board.width) / 3 ? 'right' : 'center';
    const row = cy < board.height / 3 ? 'top' : cy > (2 * board.height) / 3 ? 'bottom' : 'middle';
    return { index, x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h),
      aspect: +(b.w / b.h).toFixed(2), areaShare: +((b.w * b.h) / total).toFixed(3), position: `${row}-${col}` };
  });
}
const framing = (aspect: number) => aspect > 1.6 ? 'wide panoramic banner composition' : aspect < 0.65 ? 'tall vertical composition' : 'balanced, roughly square composition';
/** r10* + r2* + r3* → r11* */
export function composeBoxPrompts(metrics: BoxMetrics[], contentPrompts: string[], stylePrompts: string[]): string[] {
  if (!contentPrompts.length) throw new Error('Add at least one content prompt first (Prompts panel).');
  return metrics.map((m) => {
    const parts = [contentPrompts[m.index % contentPrompts.length], framing(m.aspect)];
    if (m.areaShare > 0.25) parts.push('hero image, rich detail');
    else if (m.areaShare < 0.04) parts.push('small supporting image, simple and legible');
    if (stylePrompts.length) parts.push(`style: ${stylePrompts.join(', ')}`);
    return parts.join('; ');
  });
}

// ---------- process 4 ----------
export interface TargetedRequest { elementId: string; request: ModifyRequest }
/** r13 + r2* + r3* + r14 + r15 → r16* (one request per image touched by the selection) */
export function composeSketchEditRequests(board: Board, region: Rect, strokes: Stroke[], contentPrompts: string[], stylePrompts: string[]): TargetedRequest[] {
  return board.elements.filter(isSvgImage).flatMap((el) => {
    const part = intersection(el, region);
    if (!part) return [];
    const local = strokes.map((s) => s.filter((p) => p.x >= el.x && p.x <= el.x + el.w && p.y >= el.y && p.y <= el.y + el.h)).filter((s) => s.length > 1);
    if (!local.length) return [];
    return [{ elementId: el.id, request: { operation: 'sketch-edit' as const, svg: currentSrc(el), ...vbSize(el),
      region: toLocalRect(el, part), strokes: local.map((s) => toLocalStroke(el, s)), contentPrompts, stylePrompts } }];
  });
}

// ---------- processes 5 and 6 ----------
/** r13 + r12* + r19/r24 + r20/r25 → r21* or r26* : translate board coordinates into each touched generated image's own coordinates */
export function translateImageEdit(board: Board, region: Rect, target: Rect, operation: Extract<ModifyOperation, 'move' | 'resize'>): TargetedRequest[] {
  return board.elements.filter(isGenerated).flatMap((el) => {
    const part = intersection(el, region);
    if (!part) return [];
    const dx = target.x - region.x, dy = target.y - region.y;
    const sx = target.w / region.w, sy = target.h / region.h;
    const movedPart: Rect = { x: region.x + dx + (part.x - region.x) * sx, y: region.y + dy + (part.y - region.y) * sy, w: part.w * sx, h: part.h * sy };
    const clipped = intersection(el, movedPart) ?? intersection(el, { ...movedPart, x: Math.max(el.x, Math.min(movedPart.x, el.x + el.w - movedPart.w)), y: Math.max(el.y, Math.min(movedPart.y, el.y + el.h - movedPart.h)) });
    if (!clipped) return [];
    return [{ elementId: el.id, request: { operation, svg: currentSrc(el), ...vbSize(el), region: toLocalRect(el, part), target: toLocalRect(el, clipped) } }];
  });
}

// ---------- process 7 ----------
/** r29 + r2* + r3* → r30 (+ placement rect and local sketch) */
export function composeSketchPrompt(board: Board, strokes: Stroke[], contentPrompts: string[], stylePrompts: string[]) {
  const bbox = strokesBBox(strokes, 12);
  if (!bbox) throw new Error('Draw a sketch on the board first.');
  const rect = clampRect({ ...bbox, w: Math.max(bbox.w, 64), h: Math.max(bbox.h, 64) }, board);
  const subject = contentPrompts.length ? contentPrompts.join('; ') : 'the sketched subject';
  const prompt = `${subject}${stylePrompts.length ? `. Style: ${stylePrompts.join(', ')}` : ''}`;
  const local = strokes.map((s) => s.map((p) => ({ x: p.x - rect.x, y: p.y - rect.y })));
  const request: GenerateRequest = { prompt, width: Math.round(rect.w), height: Math.round(rect.h), sketch: { strokes: local } };
  return { prompt, rect, request };
}

// ---------- process 8 ----------
function esc(s: string) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function stripOuterSvg(svg: string, prefix: string) {
  return prefixIds(svg, prefix).replace(/^[\s\S]*?<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
}
/** Renders board elements that intersect `region` into a standalone SVG in region coordinates. */
export function renderRegionSvg(board: Board, region: Rect): string {
  const parts = board.elements.filter((e) => intersection(e, region)).map((e) => {
    const x = e.x - region.x, y = e.y - region.y;
    if (e.kind === 'text') return `<text x="${x}" y="${y + e.fontSize}" font-size="${e.fontSize}" fill="${e.color}" font-family="sans-serif">${esc(e.text)}</text>`;
    if (e.kind === 'shape') return e.shape === 'rect'
      ? `<rect x="${x}" y="${y}" width="${e.w}" height="${e.h}" fill="${e.fill}"/>`
      : `<ellipse cx="${x + e.w / 2}" cy="${y + e.h / 2}" rx="${e.w / 2}" ry="${e.h / 2}" fill="${e.fill}"/>`;
    if (e.format === 'raster') return `<rect x="${x}" y="${y}" width="${e.w}" height="${e.h}" fill="#bbb"/><!-- uploaded photo -->`;
    const vb = viewBoxOf(currentSrc(e), e.w, e.h);
    return `<svg x="${x}" y="${y}" width="${e.w}" height="${e.h}" viewBox="${vb.x} ${vb.y} ${vb.w} ${vb.h}" preserveAspectRatio="none">${stripOuterSvg(currentSrc(e), `${e.id}-`)}</svg>`;
  });
  const w = Math.round(region.w), h = Math.round(region.h);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${board.background}"/>${parts.join('')}</svg>`;
}
/** r1_3 + r2* + r3* + r33 → r34 */
export function composeRestyleRequest(board: Board, region: Rect, contentPrompts: string[], stylePrompts: string[]): ModifyRequest {
  return { operation: 'restyle', svg: renderRegionSvg(board, region), width: Math.round(region.w), height: Math.round(region.h), contentPrompts, stylePrompts };
}

// ---------- process 9 ----------
export interface Cutout { id: string; elementId: string; source: Rect /* board coords */ }
export interface CollagePiece { cutout: Cutout; x: number; y: number; w: number; h: number }
/** r37* — cut-outs must lie inside generated images. */
export function cutoutsFromRects(board: Board, rects: Rect[]): Cutout[] {
  return rects.flatMap((r) => {
    const el = board.elements.filter(isGenerated).reverse().find((e) => intersection(e, r));
    const part = el && intersection(el, r);
    return el && part ? [{ id: newId('cut'), elementId: el.id, source: part }] : [];
  });
}
/** r38: the collage the human arranged, rendered as SVG. */
export function renderCollageSvg(board: Board, pieces: CollagePiece[], w: number, h: number): string {
  const body = pieces.map((p, i) => {
    const el = board.elements.find((e) => e.id === p.cutout.elementId) as ImageElement | undefined;
    if (!el) return '';
    const local = toLocalRect(el, p.cutout.source);
    return `<svg x="${Math.round(p.x)}" y="${Math.round(p.y)}" width="${Math.round(p.w)}" height="${Math.round(p.h)}" viewBox="${local.x} ${local.y} ${local.w} ${local.h}" preserveAspectRatio="none">${stripOuterSvg(currentSrc(el), `c${i}-`)}</svg>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#ffffff"/>${body.join('')}</svg>`;
}
/** r38 → r39 */
export function composeBlendRequest(collageSvg: string, w: number, h: number): ModifyRequest {
  return { operation: 'blend', svg: collageSvg, width: w, height: h };
}

// ---------- process 10 ----------
/** r7_2 (annotated image) → r42 */
export function composeRefineRequest(el: ImageElement, strokes: Stroke[], notes: { at: Point; text: string }[]): ModifyRequest {
  return { operation: 'refine', svg: currentSrc(el), ...vbSize(el), strokes, notes };
}

// ---------- process 11 ----------
const NAMED: Record<string, string> = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00', orange: '#ffa500', purple: '#800080', gray: '#808080', grey: '#808080', pink: '#ffc0cb', brown: '#a52a2a', navy: '#000080', teal: '#008080' };
const COLOR_RE = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b|rgb\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*\)|(?<=(?:fill|stroke|stop-color|color)\s*[=:]\s*["']?)(?:white|black|red|green|blue|yellow|orange|purple|gray|grey|pink|brown|navy|teal)\b/g;
export function normColor(c: string): string | null {
  c = c.trim().toLowerCase();
  if (NAMED[c]) return NAMED[c];
  if (/^#[0-9a-f]{3}$/.test(c)) return '#' + c.slice(1).split('').map((d) => d + d).join('');
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  const m = c.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (m) return '#' + [m[1], m[2], m[3]].map((v) => Math.min(255, +v).toString(16).padStart(2, '0')).join('');
  return null;
}
function colorsIn(board: Board): string[] {
  const out: string[] = [board.background];
  for (const e of board.elements) {
    if (e.kind === 'text') out.push(e.color);
    else if (e.kind === 'shape') out.push(e.fill);
    else if (e.format === 'svg') out.push(...(currentSrc(e).match(COLOR_RE) ?? []));
  }
  return out.map(normColor).filter((c): c is string => !!c);
}
/** r13 → r43 */
export function extractPalette(board: Board, max = 24): PaletteEntry[] {
  const counts = new Map<string, number>();
  for (const c of colorsIn(board)) counts.set(c, (counts.get(c) ?? 0) + 1);
  return [...counts.entries()].map(([color, count]) => ({ color, count })).sort((a, b) => b.count - a.count).slice(0, max);
}
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function nearest(c: string, keep: string[]): string {
  const [r, g, b] = rgb(c);
  let best = keep[0], bd = Infinity;
  for (const k of keep) {
    const [r2, g2, b2] = rgb(k);
    const rm = (r + r2) / 2; // redmean colour distance
    const d = (2 + rm / 256) * (r - r2) ** 2 + 4 * (g - g2) ** 2 + (2 + (255 - rm) / 256) * (b - b2) ** 2;
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}
/** r43 + r45 → r46 : every colour on the board is mapped to the nearest kept colour. */
export function recolorBoard(board: Board, keep: string[]): Board {
  if (!keep.length) return board;
  const map = (c: string) => { const n = normColor(c); return n ? nearest(n, keep) : c; };
  return {
    ...board,
    background: map(board.background),
    elements: board.elements.map((e) => {
      if (e.kind === 'text') return { ...e, color: map(e.color) };
      if (e.kind === 'shape') return { ...e, fill: map(e.fill) };
      if (e.format !== 'svg') return e;
      const svg = currentSrc(e).replace(COLOR_RE, (m) => map(m));
      return { ...e, versions: [...e.versions.slice(0, e.current + 1), svg], current: e.current + 1 };
    }),
  };
}

// ---------- process 12 ----------
/** Minimal SVG tag-tree parser (no DOM needed), depth-limited. */
export function parseSvgTree(svg: string, maxDepth = 4, maxChildren = 12): GraphNode[] {
  const root: GraphNode = { id: 'root', label: 'root', children: [] };
  const stack: { node: GraphNode; depth: number }[] = [{ node: root, depth: 0 }];
  const re = /<(\/?)([a-zA-Z][\w:-]*)([^>]*?)(\/?)>/g;
  let m: RegExpExecArray | null, n = 0;
  while ((m = re.exec(svg))) {
    const [, close, tag, attrs, selfClose] = m;
    if (close) { if (stack.length > 1) stack.pop(); continue; }
    const top = stack[stack.length - 1];
    const id = attrs.match(/\sid="([^"]+)"/)?.[1];
    const fill = attrs.match(/\sfill="([^"]+)"/)?.[1];
    const node: GraphNode = { id: `n${n++}`, label: [tag, id && `#${id}`, fill && fill !== 'none' && `fill ${fill}`].filter(Boolean).join(' '), children: [] };
    if (top.depth < maxDepth) {
      if (top.node.children.length < maxChildren) top.node.children.push(node);
      else if (top.node.children.length === maxChildren) top.node.children.push({ id: `n${n++}`, label: '…', children: [] });
    }
    if (!selfClose) stack.push({ node, depth: top.depth + 1 });
  }
  return root.children;
}
/** r13 + r47 → r48 */
export function extractSceneGraph(board: Board, region: Rect): GraphNode {
  const children = board.elements.filter((e) => intersection(e, region)).map((e): GraphNode => {
    if (e.kind === 'text') return { id: e.id, label: `text "${e.text.slice(0, 24)}"`, children: [] };
    if (e.kind === 'shape') return { id: e.id, label: `${e.shape} ${e.fill}`, children: [] };
    if (e.format === 'raster') return { id: e.id, label: 'uploaded image', children: [] };
    const svgRoot = parseSvgTree(currentSrc(e))[0];
    return { id: e.id, label: `image (${e.origin})`, children: svgRoot?.children ?? [] };
  });
  return { id: 'board', label: `selection ${Math.round(region.w)}×${Math.round(region.h)}`, children };
}
export interface LaidOutNode { node: GraphNode; x: number; y: number; parent?: LaidOutNode }
/** r48 → r49 layout: simple tidy tree (leaves in order, parents centred over children). */
export function layoutTree(root: GraphNode, dx = 170, dy = 22): LaidOutNode[] {
  const out: LaidOutNode[] = [];
  let leaf = 0;
  const visit = (node: GraphNode, depth: number, parent?: LaidOutNode): LaidOutNode => {
    const me: LaidOutNode = { node, x: depth * dx, y: 0, parent };
    out.push(me);
    if (!node.children.length) me.y = leaf++ * dy;
    else { const kids = node.children.map((c) => visit(c, depth + 1, me)); me.y = (kids[0].y + kids[kids.length - 1].y) / 2; }
    return me;
  };
  visit(root, 0);
  return out;
}
