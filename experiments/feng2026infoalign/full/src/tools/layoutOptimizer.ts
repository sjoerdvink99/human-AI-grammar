// tool_2 [generate]: constraint-based layout optimization. For each layout type, searches the layout's
// free parameters (columns, splits, radii, widths) under non-overlap and fit constraints and keeps the
// candidate with the best objective (compactness, balance, aspect) → layout_blueprints_1*.
import type {
  Blueprint,
  BlueprintElement,
  ChartSpec,
  Highlight,
  LayoutRanking,
  LayoutType,
  StoryLink,
  StoryPiece,
  StoryUnit,
  Style,
} from '../../shared/types.ts';
import { findHub } from './layoutScoring.ts';
import { lineHeight, measure, textHeight, wrap, type Measure } from './text.ts';

export const W = 900;
export const M = 40;
export const TYPO = { title: 34, pieceTitle: 19, unit: 14, pad: 16, icon: 52, gap: 24 };
export const chartHeight = (c: ChartSpec) => (c.type === 'number' ? 70 : c.type === 'pictograph' ? 90 : 140);

export interface LayoutInput {
  title: string;
  pieces: StoryPiece[];
  links: StoryLink[];
  units: StoryUnit[];
  charts: ChartSpec[];
  /** highlighted phrases are set in bold, so they affect text wrapping */
  highlights?: Highlight[];
  style: Style;
  rankings: LayoutRanking[];
  measure?: Measure;
}

interface Block {
  elements: BlueprintElement[];
  w: number;
  h: number;
}

/** Lays out one story piece (title, icon, units, charts) inside a box of width w at the origin. */
function pieceBlock(inp: LayoutInput, piece: StoryPiece, w: number): Block {
  const m = inp.measure ?? measure;
  const { pad, icon } = TYPO;
  const els: BlueprintElement[] = [];
  const titleW = w - 2 * pad - icon - 12;
  const titleH = textHeight(piece.title, titleW, TYPO.pieceTitle, inp.style.titleFont, 700, m);
  els.push({ kind: 'icon', ref: piece.id, x: pad, y: pad, w: icon, h: icon });
  els.push({ kind: 'pieceTitle', ref: piece.id, x: pad + icon + 12, y: pad + Math.max(0, (icon - titleH) / 2), w: titleW, h: titleH });
  let y = pad + Math.max(icon, titleH) + 12;
  const inner = w - 2 * pad;
  const unitHeight = (u: StoryUnit, width: number) =>
    wrap(u.text, (inp.highlights ?? []).filter((h) => h.unitId === u.id).map((h) => h.phrase), width, TYPO.unit, inp.style.bodyFont, 400, m).length *
    lineHeight(TYPO.unit);
  for (const u of inp.units.filter((u) => u.pieceId === piece.id)) {
    const chart = inp.charts.find((c) => c.unitId === u.id);
    if (chart && inner >= 420) {
      const tw = Math.round(inner * 0.5);
      const cw = inner - tw - 12;
      const th = unitHeight(u, tw);
      const ch = chartHeight(chart);
      const rowH = Math.max(th, ch);
      els.push({ kind: 'unit', ref: u.id, x: pad, y: y + (rowH - th) / 2, w: tw, h: th });
      els.push({ kind: 'chart', ref: u.id, x: pad + tw + 12, y: y + (rowH - ch) / 2, w: cw, h: ch });
      y += rowH + 12;
    } else {
      const th = unitHeight(u, inner);
      els.push({ kind: 'unit', ref: u.id, x: pad, y, w: inner, h: th });
      y += th + 8;
      if (chart) {
        const ch = chartHeight(chart);
        els.push({ kind: 'chart', ref: u.id, x: pad, y, w: inner, h: ch });
        y += ch + 12;
      }
    }
  }
  const h = y + pad - 8;
  return { elements: [{ kind: 'piece', ref: piece.id, x: 0, y: 0, w, h }, ...els], w, h };
}

const place = (b: Block, x: number, y: number): BlueprintElement[] =>
  b.elements.map((e) => ({ ...e, x: e.x + x, y: e.y + y }));

function header(inp: LayoutInput, width: number) {
  const m = inp.measure ?? measure;
  const h = textHeight(inp.title, width - 2 * M, TYPO.title, inp.style.titleFont, 800, m);
  const elements: BlueprintElement[] = [{ kind: 'title', ref: '', x: M, y: M, w: width - 2 * M, h }];
  return { elements, bottom: M + h + 28 };
}

interface Candidate {
  elements: BlueprintElement[];
  width: number;
  height: number;
  /** lower is better */
  cost: number;
}

const blockArea = (els: BlueprintElement[]) => els.filter((e) => e.kind === 'piece').reduce((a, e) => a + e.w * e.h, 0);
const baseCost = (els: BlueprintElement[], width: number, height: number) => {
  const whitespace = 1 - blockArea(els) / (width * height);
  const aspect = height / width;
  return whitespace + 0.15 * Math.max(0, aspect - 2.2); // prefer filled canvases, penalize very tall posters
};

function layoutList(inp: LayoutInput): Candidate {
  const hd = header(inp, W);
  let y = hd.bottom;
  const els = [...hd.elements];
  for (const p of inp.pieces) {
    const b = pieceBlock(inp, p, W - 2 * M);
    els.push(...place(b, M, y));
    y += b.h + TYPO.gap;
  }
  const height = y - TYPO.gap + M;
  return { elements: els, width: W, height, cost: baseCost(els, W, height) };
}

function layoutTimeline(inp: LayoutInput): Candidate {
  const hd = header(inp, W);
  const axisX = M + 18;
  const x = M + 56;
  let y = hd.bottom;
  const els = [...hd.elements];
  const dots: BlueprintElement[] = [];
  for (const p of inp.pieces) {
    const b = pieceBlock(inp, p, W - x - M);
    els.push(...place(b, x, y));
    dots.push({ kind: 'connector', ref: `dot:${p.id}`, x: axisX, y: y + TYPO.pad + TYPO.icon / 2, w: 0, h: 0 });
    y += b.h + TYPO.gap;
  }
  const height = y - TYPO.gap + M;
  const axis: BlueprintElement = { kind: 'connector', ref: 'axis', x: axisX, y: hd.bottom, w: 0, h: 0, x2: axisX, y2: height - M };
  const all = [axis, ...dots, ...els];
  return { elements: all, width: W, height, cost: baseCost(all, W, height) };
}

function layoutGrid(inp: LayoutInput): Candidate {
  const n = inp.pieces.length;
  const options = [1, 2, 3].filter((c) => c <= n && (c > 1 || n <= 2));
  let best: Candidate | null = null;
  for (const cols of options) {
    const hd = header(inp, W);
    const cw = (W - 2 * M - (cols - 1) * TYPO.gap) / cols;
    const blocks = inp.pieces.map((p) => pieceBlock(inp, p, cw));
    const els = [...hd.elements];
    let y = hd.bottom;
    let slack = 0;
    for (let r = 0; r * cols < n; r++) {
      const row = blocks.slice(r * cols, r * cols + cols);
      const rowH = Math.max(...row.map((b) => b.h));
      row.forEach((b, i) => {
        // constraint: equal heights per row; stretch cards to the row height
        const stretched = { ...b, elements: b.elements.map((e) => (e.kind === 'piece' ? { ...e, h: rowH } : e)) };
        els.push(...place(stretched, M + i * (cw + TYPO.gap), y));
        slack += rowH - b.h;
      });
      y += rowH + TYPO.gap;
    }
    const height = y - TYPO.gap + M;
    const emptyCells = (cols - (n % cols || cols)) * 0.12;
    const cost = baseCost(els, W, height) + slack / (W * 2) + emptyCells;
    if (!best || cost < best.cost) best = { elements: els, width: W, height, cost };
  }
  return best!;
}

function layoutComparison(inp: LayoutInput): Candidate {
  const n = inp.pieces.length;
  const hd = header(inp, W);
  const cw = (W - 2 * M - 48) / 2;
  const blocks = new Map(inp.pieces.map((p) => [p.id, pieceBlock(inp, p, cw)]));
  const contrast = inp.links.filter((l) => l.relation === 'contrast');
  let best: Candidate | null = null;
  // enumerate two-sided partitions (piece 0 fixed on the left to break symmetry)
  for (let mask = 0; mask < 1 << n; mask++) {
    if (mask & 1) continue;
    const right = inp.pieces.filter((_, i) => mask & (1 << i));
    const left = inp.pieces.filter((_, i) => !(mask & (1 << i)));
    if (right.length === 0 || Math.abs(left.length - right.length) > 1) continue;
    const side = (ps: StoryPiece[], x: number) => {
      let y = hd.bottom;
      const els: BlueprintElement[] = [];
      for (const p of ps) {
        const b = blocks.get(p.id)!;
        els.push(...place(b, x, y));
        y += b.h + TYPO.gap;
      }
      return { els, bottom: y - TYPO.gap };
    };
    const l = side(left, M);
    const r = side(right, W - M - cw);
    const bottom = Math.max(l.bottom, r.bottom);
    const height = bottom + M;
    // constraint: contrasting pieces should sit on opposite sides
    const violations = contrast.filter(
      (c) => left.some((p) => p.id === c.from) === left.some((p) => p.id === c.to),
    ).length;
    // keep narrative order: penalize inversions within each side
    const els = [
      ...hd.elements,
      { kind: 'connector' as const, ref: 'divider', x: W / 2, y: hd.bottom, w: 0, h: 0, x2: W / 2, y2: bottom },
      ...l.els,
      ...r.els,
    ];
    const cost = baseCost(els, W, height) + violations * 0.5 + Math.abs(l.bottom - r.bottom) / 2000;
    if (!best || cost < best.cost) best = { elements: els, width: W, height, cost };
  }
  return best ?? layoutList(inp);
}

const overlaps = (a: BlueprintElement, b: BlueprintElement, gap: number) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

function layoutRadial(inp: LayoutInput): Candidate {
  const h = findHub(inp.pieces, inp.links).id;
  const others = inp.pieces.filter((p) => p.id !== h);
  const hubPiece = inp.pieces.find((p) => p.id === h)!;
  let best: Candidate | null = null;
  for (const bw of [220, 250, 280]) {
    const hubB = pieceBlock(inp, hubPiece, bw + 40);
    const bs = others.map((p) => pieceBlock(inp, p, bw));
    // grow the ellipse until no blocks overlap (non-overlap constraint)
    for (let scale = 1; scale < 6; scale += 0.1) {
      const rx = (hubB.w / 2 + bw / 2 + 30) * scale;
      const ry = (hubB.h / 2 + 90) * scale;
      const boxes: BlueprintElement[] = [{ kind: 'piece', ref: h, x: -hubB.w / 2, y: -hubB.h / 2, w: hubB.w, h: hubB.h }];
      bs.forEach((b, i) => {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / bs.length;
        const cx = rx * Math.cos(a);
        const cy = ry * Math.sin(a);
        boxes.push({ kind: 'piece', ref: others[i].id, x: cx - b.w / 2, y: cy - b.h / 2, w: b.w, h: b.h });
      });
      let ok = true;
      for (let i = 0; i < boxes.length && ok; i++)
        for (let j = i + 1; j < boxes.length && ok; j++) if (overlaps(boxes[i], boxes[j], 16)) ok = false;
      if (!ok) continue;
      const minX = Math.min(...boxes.map((b) => b.x));
      const maxX = Math.max(...boxes.map((b) => b.x + b.w));
      const minY = Math.min(...boxes.map((b) => b.y));
      const maxY = Math.max(...boxes.map((b) => b.y + b.h));
      const width = Math.max(W, Math.ceil(maxX - minX + 2 * M));
      const hd = header(inp, width);
      const ox = (width - (maxX - minX)) / 2 - minX;
      const oy = hd.bottom - minY;
      const els: BlueprintElement[] = [...hd.elements];
      const hubBox = boxes[0];
      const hubC = { x: hubBox.x + ox + hubBox.w / 2, y: hubBox.y + oy + hubBox.h / 2 };
      boxes.slice(1).forEach((b) =>
        els.push({ kind: 'connector', ref: `spoke:${b.ref}`, x: hubC.x, y: hubC.y, w: 0, h: 0, x2: b.x + ox + b.w / 2, y2: b.y + oy + b.h / 2 }),
      );
      els.push(...place(hubB, hubBox.x + ox, hubBox.y + oy));
      bs.forEach((b, i) => els.push(...place(b, boxes[i + 1].x + ox, boxes[i + 1].y + oy)));
      const height = Math.ceil(maxY - minY + oy + M);
      const cost = baseCost(els, width, height) + (width > W ? (width - W) / W : 0);
      if (!best || cost < best.cost) best = { elements: els, width, height, cost };
      break;
    }
  }
  return best ?? layoutList(inp);
}

function layoutFlow(inp: LayoutInput): Candidate {
  let best: Candidate | null = null;
  for (const frac of [0.55, 0.65, 0.75]) {
    const hd = header(inp, W);
    const bw = Math.round((W - 2 * M) * frac);
    const els: BlueprintElement[] = [...hd.elements];
    const arrows: BlueprintElement[] = [];
    let y = hd.bottom;
    let prev: BlueprintElement | null = null;
    inp.pieces.forEach((p, i) => {
      const b = pieceBlock(inp, p, bw);
      const x = i % 2 === 0 ? M : W - M - bw;
      els.push(...place(b, x, y));
      const box = { kind: 'piece' as const, ref: p.id, x, y, w: bw, h: b.h };
      if (prev) {
        const fromX = prev.x + prev.w / 2;
        const toX = x + bw / 2;
        arrows.push({ kind: 'connector', ref: `arrow:${prev.ref}>${p.id}`, x: fromX, y: prev.y + prev.h, w: 0, h: 0, x2: toX, y2: y });
      }
      prev = box;
      y += b.h + 44;
    });
    const height = y - 44 + M;
    const all = [...arrows, ...els];
    const cost = baseCost(all, W, height);
    if (!best || cost < best.cost) best = { elements: all, width: W, height, cost };
  }
  return best!;
}

const GENERATORS: Record<LayoutType, (i: LayoutInput) => Candidate> = {
  list: layoutList,
  timeline: layoutTimeline,
  grid: layoutGrid,
  comparison: layoutComparison,
  radial: layoutRadial,
  flow: layoutFlow,
};

/** Generates one optimized blueprint per layout type, ordered by ranking score and fit. */
export function generateBlueprints(inp: LayoutInput): Blueprint[] {
  if (inp.pieces.length === 0) return [];
  return inp.rankings
    .map((r) => {
      const c = GENERATORS[r.layout](inp);
      const fit = Math.max(0, 1 - c.cost); // 0..1
      return {
        layout: r.layout,
        width: Math.round(c.width),
        height: Math.round(c.height),
        score: Math.round(r.score * 0.75 + fit * 25),
        elements: c.elements.map((e) => ({ ...e, x: Math.round(e.x), y: Math.round(e.y), w: Math.round(e.w), h: Math.round(e.h) })),
      };
    })
    .sort((a, b) => b.score - a.score);
}

export { lineHeight };
