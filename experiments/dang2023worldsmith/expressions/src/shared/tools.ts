// [tool …] steps of the design: deterministic translate / compose / extract / expand.
import { nest, uid, wrap, r } from './svg.ts';
import {
  TILE,
  type HistoryGraph,
  type HistoryNode,
  type HistoryNodeKind,
  type LayoutCell,
  type Mask,
  type Placement,
  type Rect,
  type RegionSpec,
  type Stroke,
  type Svg,
  type Tile,
} from './types.ts';

// ---------- masks ----------

export function maskFromRects(width: number, height: number, rects: (Rect & { label?: string })[]): Mask {
  const body = rects.map((q) => `<rect x="${r(q.x)}" y="${r(q.y)}" width="${r(q.w)}" height="${r(q.h)}" fill="#fff"/>`).join('');
  return {
    width,
    height,
    rects,
    svg: wrap(width, height, `<rect width="${width}" height="${height}" fill="#000"/>${body}`),
  };
}

const clampRect = (q: Rect, w: number, h: number): Rect => {
  const x = Math.max(0, Math.min(q.x, q.x + q.w));
  const y = Math.max(0, Math.min(q.y, q.y + q.h));
  const x2 = Math.min(w, Math.max(q.x, q.x + q.w));
  const y2 = Math.min(h, Math.max(q.y, q.y + q.h));
  return { x, y, w: Math.max(0, x2 - x), h: Math.max(0, y2 - y) };
};

/** P4 [tool translate]: regions_1 (+ descriptions) → region_masks_1, one mask per region. */
export function regionsToMasks(regions: RegionSpec[]): Mask[] {
  return regions
    .filter((g) => g.rect && g.description.trim())
    .map((g) => {
      const q = clampRect(g.rect!, TILE, TILE);
      return maskFromRects(TILE, TILE, [{ ...q, label: g.description.trim() }]);
    })
    .filter((m) => m.rects[0].w >= 4 && m.rects[0].h >= 4);
}

/** P8: asset_border_1 — a ring of `border` units around the placed asset, as a mask. */
export function assetBorderMask(p: Placement, border: number): Mask {
  const o = clampRect({ x: p.x - border, y: p.y - border, w: p.size + 2 * border, h: p.size + 2 * border }, TILE, TILE);
  const i = clampRect({ x: p.x + border, y: p.y + border, w: p.size - 2 * border, h: p.size - 2 * border }, TILE, TILE);
  const rects: Rect[] = [
    { x: o.x, y: o.y, w: o.w, h: Math.max(0, i.y - o.y) }, // top
    { x: o.x, y: i.y + i.h, w: o.w, h: Math.max(0, o.y + o.h - (i.y + i.h)) }, // bottom
    { x: o.x, y: i.y, w: Math.max(0, i.x - o.x), h: i.h }, // left
    { x: i.x + i.w, y: i.y, w: Math.max(0, o.x + o.w - (i.x + i.w)), h: i.h }, // right
  ].filter((q) => q.w > 0 && q.h > 0);
  return maskFromRects(TILE, TILE, rects);
}

/** P9/P10 [tool translate]: tile_layout + blend_prompt → blend_mask, bands centred on shared tile edges. */
export function layoutToBlendMask(layout: LayoutCell[], band = 128): Mask {
  const { cols, rows, minC, minR } = layoutBounds(layout);
  const occ = new Set(layout.map((c) => `${c.col},${c.row}`));
  const rects: (Rect & { label: string })[] = [];
  const h = band / 2;
  for (const c of layout) {
    const x = (c.col - minC) * TILE;
    const y = (c.row - minR) * TILE;
    if (occ.has(`${c.col + 1},${c.row}`)) rects.push({ x: x + TILE - h, y, w: band, h: TILE, label: 'vertical seam' });
    if (occ.has(`${c.col},${c.row + 1}`)) rects.push({ x, y: y + TILE - h, w: TILE, h: band, label: 'horizontal seam' });
  }
  return maskFromRects(cols * TILE, rows * TILE, rects);
}

export function layoutBounds(layout: LayoutCell[]) {
  if (!layout.length) return { cols: 0, rows: 0, minC: 0, minR: 0 };
  const minC = Math.min(...layout.map((c) => c.col));
  const minR = Math.min(...layout.map((c) => c.row));
  const cols = Math.max(...layout.map((c) => c.col)) - minC + 1;
  const rows = Math.max(...layout.map((c) => c.row)) - minR + 1;
  return { cols, rows, minC, minR };
}

// ---------- visual composition ----------

/** sketch_1/sketch_2 strokes → SVG (also used as compact model context). */
export function strokesToSvg(strokes: Stroke[], background?: string): Svg {
  const paths = strokes
    .filter((s) => s.points.length)
    .map((s) => {
      const pts = simplify(s.points);
      const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${Math.round(x)} ${Math.round(y)}`).join('');
      return `<path d="${d}" stroke="${s.color}" stroke-width="${s.width}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
    })
    .join('');
  return wrap(TILE, TILE, `${background ? `<rect width="${TILE}" height="${TILE}" fill="${background}"/>` : ''}${paths}`);
}

function simplify(points: [number, number][], minDist = 4): [number, number][] {
  const out: [number, number][] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= minDist) out.push(p);
  }
  const end = points[points.length - 1];
  if (end && out[out.length - 1] !== end) out.push(end);
  return out;
}

/** Keep `base` everywhere except inside `mask`, where `overlay` (a model output) shows through. */
export function clipOverlay(base: Svg, overlay: Svg, mask: Mask): Svg {
  const cid = uid('clip');
  const clip = mask.rects.map((q) => `<rect x="${r(q.x)}" y="${r(q.y)}" width="${r(q.w)}" height="${r(q.h)}"/>`).join('');
  return wrap(
    mask.width,
    mask.height,
    `<defs><clipPath id="${cid}">${clip}</clipPath></defs>` +
      nest(base, 0, 0, mask.width, mask.height) +
      `<g clip-path="url(#${cid})">${nest(overlay, 0, 0, mask.width, mask.height)}</g>`,
  );
}

/** P8 [human compose]: tile_image_1 + asset_1 placed → composite_canvas_1. */
export function composeCanvas(tileSvg: Svg, assetSvg: Svg, p: Placement): Svg {
  return wrap(TILE, TILE, nest(tileSvg, 0, 0, TILE, TILE) + nest(assetSvg, p.x, p.y, p.size, p.size));
}

/** P9 base world: image_tiles placed exactly per tile_layout (model fills only the blend mask). */
export function placeTiles(layout: LayoutCell[], tiles: Tile[]): Svg {
  const { cols, rows, minC, minR } = layoutBounds(layout);
  const body = layout
    .map((c) => {
      const t = tiles.find((x) => x.id === c.tileId);
      return t ? nest(currentSvg(t), (c.col - minC) * TILE, (c.row - minR) * TILE, TILE, TILE) : '';
    })
    .join('');
  return wrap(cols * TILE, rows * TILE, `<rect width="100%" height="100%" fill="#222"/>${body}`);
}

export const currentSvg = (t: Tile) => t.versions[t.current].svg;
export const currentPrompt = (t: Tile) => t.versions[t.current].prompt;

// ---------- history graph ----------

/** P5 [tool compose]: scene_prompt_1 + tile_candidates_1 → history_1 (a prompt node with image children). */
export function composeHistory(h: HistoryGraph, prompt: string, candidates: Svg[]): HistoryGraph {
  const root: HistoryNode = { id: uid('h'), kind: 'prompt', prompt, parentId: null, createdAt: Date.now() };
  return { nodes: [...h.nodes, root, ...children(root, candidates, 'image')] };
}

/** P6/P7 [tool expand]: attach a new prompt node + its candidates under the selected history node. */
export function expandHistory(
  h: HistoryGraph,
  parentId: string,
  prompt: string,
  candidates: Svg[],
  kind: 'image' | 'asset',
): HistoryGraph {
  const pnode: HistoryNode = {
    id: uid('h'),
    kind: kind === 'asset' ? 'asset-prompt' : 'prompt',
    prompt,
    parentId,
    createdAt: Date.now(),
  };
  return { nodes: [...h.nodes, pnode, ...children(pnode, candidates, kind)] };
}

function children(parent: HistoryNode, svgs: Svg[], kind: HistoryNodeKind): HistoryNode[] {
  return svgs.map((svg) => ({
    id: uid('h'),
    kind,
    prompt: parent.prompt,
    svg,
    parentId: parent.id,
    createdAt: Date.now(),
  }));
}

/** P6 [tool extract]: history_node_1 → scene_prompt_1 + tile_image_1. Prompt nodes yield their first image. */
export function extractFromNode(h: HistoryGraph, nodeId: string): { prompt: string; svg: Svg | null } {
  const n = h.nodes.find((x) => x.id === nodeId);
  if (!n) return { prompt: '', svg: null };
  if (n.svg) return { prompt: n.prompt, svg: n.svg };
  const child = h.nodes.find((x) => x.parentId === n.id && x.svg);
  return { prompt: n.prompt, svg: child?.svg ?? null };
}
