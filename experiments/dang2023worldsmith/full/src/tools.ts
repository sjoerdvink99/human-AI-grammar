// [tool …] steps: deterministic conversion, masking and composition. Pure functions (unit-tested).
import type { GenInputs, Mask, Point, Rect, Stroke, Svg } from './types';
import { TILE_SIZE, WORLD_H, WORLD_W } from './types';

export const uid = (p = '') => p + Math.random().toString(36).slice(2, 9);

export function svgDataUrl(svg: Svg): string {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

// ---------- strokes ----------

function simplify(points: Point[], min = 3): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p.x - q.x, p.y - q.y) >= min) out.push({ x: Math.round(p.x), y: Math.round(p.y) });
  }
  return out;
}

export function strokePath(s: Stroke): string {
  const pts = simplify(s.points);
  if (!pts.length) return '';
  if (pts.length === 1) return `M${pts[0].x} ${pts[0].y}l0.01 0`;
  return 'M' + pts.map((p) => `${p.x} ${p.y}`).join('L');
}

/** sketch → an SVG of the strokes (what the model receives as the sketch) */
export function strokesToSvg(strokes: Stroke[], w = TILE_SIZE, h = TILE_SIZE, background?: string): Svg {
  const bg = background ? `<rect width="${w}" height="${h}" fill="${background}"/>` : '';
  const paths = strokes
    .map((s) => `<path d="${strokePath(s)}" fill="none" stroke="${s.color}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${bg}${paths}</svg>`;
}

// ---------- masks ----------

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** merge a boolean cell grid into rectangles (row runs, then vertical merge of identical runs) */
export function cellsToRects(filled: boolean[][], cell: number): Rect[] {
  const rows = filled.length;
  const open = new Map<string, Rect>();
  const done: Rect[] = [];
  for (let r = 0; r < rows; r++) {
    const runs: [number, number][] = [];
    let c = 0;
    const cols = filled[r].length;
    while (c < cols) {
      if (filled[r][c]) {
        const s = c;
        while (c < cols && filled[r][c]) c++;
        runs.push([s, c - s]);
      } else c++;
    }
    const next = new Map<string, Rect>();
    for (const [s, n] of runs) {
      const key = `${s}:${n}`;
      const prev = open.get(key);
      if (prev) { prev.h += cell; next.set(key, prev); open.delete(key); }
      else next.set(key, { x: s * cell, y: r * cell, w: n * cell, h: cell });
    }
    for (const rect of open.values()) done.push(rect);
    open.clear();
    for (const [k, v] of next) open.set(k, v);
  }
  for (const rect of open.values()) done.push(rect);
  return done;
}

/** [tool translate] painted strokes → binary mask (rectangles on a grid) */
export function strokesToMask(strokes: Stroke[], w = TILE_SIZE, h = TILE_SIZE, cell = 8): Mask {
  const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell);
  const filled: boolean[][] = Array.from({ length: rows }, () => Array(cols).fill(false));
  for (const s of strokes) {
    const pts = simplify(s.points, 2);
    const reach = s.width / 2 + cell * 0.35;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[Math.min(i + 1, pts.length - 1)];
      const minC = Math.max(0, Math.floor((Math.min(a.x, b.x) - reach) / cell));
      const maxC = Math.min(cols - 1, Math.floor((Math.max(a.x, b.x) + reach) / cell));
      const minR = Math.max(0, Math.floor((Math.min(a.y, b.y) - reach) / cell));
      const maxR = Math.min(rows - 1, Math.floor((Math.max(a.y, b.y) + reach) / cell));
      for (let r = minR; r <= maxR; r++)
        for (let c = minC; c <= maxC; c++) {
          if (filled[r][c]) continue;
          if (distToSegment({ x: (c + 0.5) * cell, y: (r + 0.5) * cell }, a, b) <= reach) filled[r][c] = true;
        }
    }
  }
  return { width: w, height: h, cell, rects: cellsToRects(filled, cell) };
}

/** [tool translate] tile_layout → blend_mask: the empty canvas space not covered by any tile */
export function blendMask(layout: Record<string, Rect>, w = WORLD_W, h = WORLD_H, cell = 20): Mask {
  const cols = Math.ceil(w / cell), rows = Math.ceil(h / cell);
  const rects = Object.values(layout);
  const filled: boolean[][] = Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => {
      const cx = (c + 0.5) * cell, cy = (r + 0.5) * cell;
      return !rects.some((t) => cx >= t.x && cx <= t.x + t.w && cy >= t.y && cy <= t.y + t.h);
    }),
  );
  return { width: w, height: h, cell, rects: cellsToRects(filled, cell) };
}

export function maskArea(mask: Mask): number {
  return mask.rects.reduce((a, r) => a + r.w * r.h, 0);
}

// ---------- SVG composition ----------

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** prefix every id (and its references) so nested documents cannot collide */
export function prefixIds(markup: string, prefix: string): string {
  const ids = new Set<string>();
  markup.replace(/\sid\s*=\s*["']([^"']+)["']/g, (_m, id: string) => { ids.add(id); return ''; });
  let out = markup;
  for (const id of ids) {
    const e = esc(id);
    out = out
      .replace(new RegExp(`(\\sid\\s*=\\s*["'])${e}(["'])`, 'g'), `$1${prefix}${id}$2`)
      .replace(new RegExp(`url\\(\\s*(['"]?)#${e}\\1\\s*\\)`, 'g'), `url(#${prefix}${id})`)
      .replace(new RegExp(`((?:xlink:)?href\\s*=\\s*["'])#${e}(["'])`, 'g'), `$1#${prefix}${id}$2`);
  }
  return out;
}

export function parseSvg(svg: Svg): { viewBox: string; inner: string } {
  const open = svg.match(/<svg\b[^>]*>/i);
  if (!open) return { viewBox: `0 0 ${TILE_SIZE} ${TILE_SIZE}`, inner: '' };
  const vb = open[0].match(/viewBox\s*=\s*["']([^"']+)["']/i);
  const w = open[0].match(/\swidth\s*=\s*["']([\d.]+)/i);
  const h = open[0].match(/\sheight\s*=\s*["']([\d.]+)/i);
  const viewBox = vb ? vb[1] : `0 0 ${w ? w[1] : TILE_SIZE} ${h ? h[1] : TILE_SIZE}`;
  const start = (open.index ?? 0) + open[0].length;
  const end = svg.toLowerCase().lastIndexOf('</svg>');
  return { viewBox, inner: svg.slice(start, end < 0 ? undefined : end) };
}

/** embed a whole SVG document into a rectangle of another one, as readable markup */
export function nest(svg: Svg, r: Rect, preserve = 'xMidYMid meet'): string {
  const { viewBox, inner } = parseSvg(svg);
  return `<svg x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" viewBox="${viewBox}" preserveAspectRatio="${preserve}" overflow="hidden">${prefixIds(inner, uid('n') + '_')}</svg>`;
}

function maskDef(id: string, mask: Mask, feather: number): string {
  const rects = mask.rects.map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}"/>`).join('');
  return `<filter id="${id}f" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${feather}"/></filter>` +
    `<mask id="${id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${mask.width}" height="${mask.height}">` +
    `<g fill="#fff" filter="url(#${id}f)">${rects}</g></mask>`;
}

const doc = (w: number, h: number, body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;

/** inpainting composite: model fragment shows only inside the mask, base image elsewhere */
export function clipToMask(base: Svg, fragment: string, mask: Mask, feather = 3): Svg {
  const id = uid('m');
  const { width: w, height: h } = mask;
  return doc(w, h,
    nest(base, { x: 0, y: 0, w, h }, 'none') +
    `<defs>${maskDef(id, mask, feather)}</defs>` +
    `<g mask="url(#${id})">${prefixIds(fragment, uid('f') + '_')}</g>`);
}

/** [human compose] composite_canvas: the tile with the asset placed on it */
export function composeAsset(tile: Svg, asset: Svg, p: Rect): Svg {
  return doc(TILE_SIZE, TILE_SIZE,
    nest(tile, { x: 0, y: 0, w: TILE_SIZE, h: TILE_SIZE }, 'none') + nest(asset, p));
}

/** world_image: model fill underneath, tiles on top with feathered edges */
export function composeWorldSvg(background: Svg, tiles: { svg: Svg; rect: Rect }[], feather = 14): Svg {
  const parts = tiles.map(({ svg, rect }) => {
    const id = uid('w');
    const inset = Math.min(feather * 1.5, rect.w / 4, rect.h / 4);
    const m: Mask = { width: WORLD_W, height: WORLD_H, cell: 1, rects: [{ x: rect.x + inset, y: rect.y + inset, w: rect.w - 2 * inset, h: rect.h - 2 * inset }] };
    return `<defs>${maskDef(id, m, feather)}</defs><g mask="url(#${id})">${nest(svg, rect, 'xMidYMid slice')}</g>`;
  });
  return doc(WORLD_W, WORLD_H, nest(background, { x: 0, y: 0, w: WORLD_W, h: WORLD_H }, 'none') + parts.join(''));
}

/** history dedupe: generation inputs identity (P5 records only when inputs changed) */
export function inputsKey(i: GenInputs): string {
  const strip = (s?: string) => (s ? s.length + ':' + s.slice(0, 64) + s.slice(-64) : '');
  return JSON.stringify({ ...i, baseImage: strip(i.baseImage) });
}
