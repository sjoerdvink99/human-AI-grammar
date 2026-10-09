import { fitFontSize, textHeight } from './svg.ts';
import type {
  Blueprint,
  ChartSpec,
  Highlight,
  Icon,
  InsightLabel,
  LayoutRanking,
  Region,
  StoryLinks,
  StoryPiece,
  StoryUnit,
  Style,
} from './types.ts';

// Process 5: [tool_1 evaluate] -> layout_rankings, [tool_2 generate] -> layout_blueprints*.
// Deterministic: a fixed library of layout templates, scored against features of the content.

export const WIDTH = 800;
const M = 24; // outer margin
const GAP = 16;
const TITLE_H = 70;

export interface LayoutContent {
  story_pieces: StoryPiece[];
  story_links: StoryLinks;
  story_units: StoryUnit[];
  insight_labels?: InsightLabel[];
  highlights: Highlight[];
  charts: ChartSpec[];
  icons: Icon[];
  style: Style;
}

export interface Template {
  id: string;
  name: string;
  score: (f: Features) => { score: number; reasons: string[] };
  build: (c: LayoutContent) => { regions: Region[]; height: number };
}

export interface Features {
  nUnits: number;
  nPieces: number;
  chain: number; // fraction of consecutive pieces linked in order
  hub: number; // max piece degree / (nPieces - 1)
  hubPiece: string | null;
  chartFrac: number;
  trendFrac: number;
  valueFrac: number;
  unitsPerPiece: number;
}

export function features(c: LayoutContent): Features {
  const nP = c.story_pieces.length;
  const nU = c.story_units.length;
  const ids = c.story_pieces.map((p) => p.id);
  let consecutive = 0;
  for (let i = 0; i + 1 < nP; i++) {
    if (c.story_links.edges.some((e) => e.from === ids[i] && e.to === ids[i + 1])) consecutive++;
  }
  const degree = new Map<string, number>();
  for (const e of c.story_links.edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + 1);
    degree.set(e.to, (degree.get(e.to) ?? 0) + 1);
  }
  let hubPiece: string | null = null;
  let maxDeg = 0;
  for (const [k, v] of degree) if (v > maxDeg) [hubPiece, maxDeg] = [k, v];
  const unitIds = new Set(c.story_units.map((u) => u.id));
  const labels = (c.insight_labels ?? []).filter((l) => unitIds.has(l.unitId));
  const chartIds = new Set(c.charts.filter((ch) => unitIds.has(ch.unitId)).map((ch) => ch.unitId));
  return {
    nUnits: nU,
    nPieces: nP,
    chain: nP > 1 ? consecutive / (nP - 1) : 0,
    hub: nP > 2 ? maxDeg / (nP - 1) : 0,
    hubPiece,
    chartFrac: nU ? chartIds.size / nU : 0,
    trendFrac: nU ? labels.filter((l) => l.label === 'trend').length / nU : 0,
    valueFrac: nU ? labels.filter((l) => l.label === 'value' || l.label === 'proportion').length / nU : 0,
    unitsPerPiece: nP ? nU / nP : 0,
  };
}

/** Estimated height a unit block needs at a given width. */
export function unitHeight(c: LayoutContent, unitId: string, w: number): number {
  const u = c.story_units.find((x) => x.id === unitId);
  if (!u) return 100;
  const hasIcon = c.icons.some((i) => i.unitId === unitId);
  const textW = w - (hasIcon ? 92 : 28);
  const hl = c.highlights.find((h) => h.unitId === unitId);
  const chart = c.charts.find((ch) => ch.unitId === unitId);
  let h = 28 + textHeight(u.text, textW, 13);
  if (hl) h += textHeight(hl.text, textW, fitFontSize(hl.text, textW, 24)) + 4;
  if (hasIcon) h = Math.max(h, 80);
  if (chart) h += chart.type === 'bar' ? Math.min(22 * chart.data.length, 150) + 24 : 130;
  return Math.ceil(h);
}

const titleRegion = (): Region => ({ id: 'title', kind: 'title', x: M, y: M, w: WIDTH - 2 * M, h: TITLE_H - 10 });
const pieceOrder = (c: LayoutContent) => c.story_pieces.map((p) => ({ piece: p, units: c.story_units.filter((u) => u.pieceId === p.id) }));

const clamp = (x: number) => Math.max(0, Math.min(1, x));

export const TEMPLATES: Template[] = [
  {
    id: 'timeline',
    name: 'Vertical timeline',
    score: (f) => {
      const reasons = [`${Math.round(f.chain * 100)}% of pieces follow each other in sequence`];
      if (f.trendFrac > 0) reasons.push('contains trend insights');
      if (f.nUnits > 10) reasons.push('many units make the timeline long');
      return { score: clamp(0.35 + 0.45 * f.chain + 0.2 * f.trendFrac - (f.nUnits > 10 ? 0.2 : 0)), reasons };
    },
    build: (c) => {
      const regions: Region[] = [titleRegion()];
      const colW = (WIDTH - 2 * M - 60) / 2;
      const spine = WIDTH / 2;
      let y = M + TITLE_H;
      let side = 0;
      let prevBottom: number | null = null;
      for (const { piece, units } of pieceOrder(c)) {
        if (prevBottom !== null) {
          regions.push({ id: `c-${piece.id}`, kind: 'connector', x: spine, y: prevBottom, x2: spine, y2: y, w: 0, h: 0 });
        }
        const pieceRegion: Region = { id: `r-${piece.id}`, kind: 'piece', pieceId: piece.id, x: spine - 150, y, w: 300, h: 34 };
        regions.push(pieceRegion);
        y += 34 + GAP;
        const sideBottom = [y - GAP, y - GAP];
        let cursor = y;
        for (const u of units) {
          const h = unitHeight(c, u.id, colW);
          const s = side % 2;
          const top = Math.max(cursor, sideBottom[s] + GAP);
          regions.push({ id: `r-${u.id}`, kind: 'unit', unitId: u.id, x: s === 0 ? M : spine + 30, y: top, w: colW, h });
          sideBottom[s] = top + h;
          cursor = top + Math.round(h * 0.5);
          side++;
        }
        prevBottom = pieceRegion.y + pieceRegion.h; // spine continues from below the piece label
        y = Math.max(...sideBottom) + GAP * 2;
      }
      const maxBottom = Math.max(...regions.map((r) => r.y + r.h));
      return { regions, height: maxBottom + M };
    },
  },
  {
    id: 'grid',
    name: 'Card grid',
    score: (f) => {
      const reasons = ['works for independent facts'];
      if (f.chain < 0.5) reasons.push('story is not strongly sequential');
      if (f.nUnits % 2 === 0) reasons.push('even number of units fills the grid');
      return { score: clamp(0.4 + 0.25 * (1 - f.chain) + (f.nUnits % 2 === 0 ? 0.15 : 0) + (f.nUnits >= 4 ? 0.1 : 0)), reasons };
    },
    build: (c) => {
      const regions: Region[] = [titleRegion()];
      const colW = (WIDTH - 2 * M - GAP) / 2;
      let y = M + TITLE_H;
      const units = c.story_units;
      for (let i = 0; i < units.length; i += 2) {
        const row = units.slice(i, i + 2);
        const h = Math.max(...row.map((u) => unitHeight(c, u.id, colW)));
        row.forEach((u, j) => regions.push({ id: `r-${u.id}`, kind: 'unit', unitId: u.id, x: M + j * (colW + GAP), y, w: colW, h }));
        y += h + GAP;
      }
      return { regions, height: y + M - GAP };
    },
  },
  {
    id: 'sections',
    name: 'Sections by story piece',
    score: (f) => {
      const reasons = [`${f.unitsPerPiece.toFixed(1)} units per piece on average`];
      if (f.nPieces <= 5) reasons.push('few pieces make clear sections');
      return { score: clamp(0.3 + (f.unitsPerPiece >= 1.8 ? 0.4 : 0.15) + (f.nPieces <= 5 ? 0.2 : 0)), reasons };
    },
    build: (c) => {
      const regions: Region[] = [titleRegion()];
      let y = M + TITLE_H;
      for (const { piece, units } of pieceOrder(c)) {
        regions.push({ id: `r-${piece.id}`, kind: 'piece', pieceId: piece.id, x: M, y, w: WIDTH - 2 * M, h: 34 });
        y += 34 + 8;
        if (!units.length) continue;
        const perRow = Math.min(3, units.length);
        const w = (WIDTH - 2 * M - GAP * (perRow - 1)) / perRow;
        for (let i = 0; i < units.length; i += perRow) {
          const row = units.slice(i, i + perRow);
          const h = Math.max(...row.map((u) => unitHeight(c, u.id, w)));
          row.forEach((u, j) => regions.push({ id: `r-${u.id}`, kind: 'unit', unitId: u.id, x: M + j * (w + GAP), y, w, h }));
          y += h + GAP;
        }
        y += 8;
      }
      return { regions, height: y + M };
    },
  },
  {
    id: 'hub',
    name: 'Hub and spokes',
    score: (f) => {
      const reasons =
        f.hub > 0.6 ? ['one piece connects to most others'] : ['no clear central piece in the story links'];
      return { score: clamp(f.nPieces >= 3 ? 0.15 + 0.7 * f.hub - (f.nUnits > 8 ? 0.15 : 0) : 0.05), reasons };
    },
    build: (c) => {
      const f = features(c);
      const regions: Region[] = [titleRegion()];
      const hubId = f.hubPiece ?? c.story_pieces[0]?.id;
      const colW = 270;
      const centerW = WIDTH - 2 * M - 2 * colW - 2 * 40;
      const units = c.story_units;
      const left = units.filter((_, i) => i % 2 === 0);
      const right = units.filter((_, i) => i % 2 === 1);
      const top = M + TITLE_H;
      const place = (list: StoryUnit[], x: number) => {
        let y = top;
        return list.map((u) => {
          const h = unitHeight(c, u.id, colW);
          const r: Region = { id: `r-${u.id}`, kind: 'unit', unitId: u.id, x, y, w: colW, h };
          y += h + GAP;
          return r;
        });
      };
      const L = place(left, M);
      const R = place(right, WIDTH - M - colW);
      const bottom = Math.max(top + 160, ...[...L, ...R].map((r) => r.y + r.h));
      const cx = WIDTH / 2;
      const cy = (top + bottom) / 2;
      const hub: Region = { id: `r-${hubId}`, kind: 'piece', pieceId: hubId, x: cx - centerW / 2, y: cy - 60, w: centerW, h: 120 };
      for (const r of L) regions.push({ id: `c-${r.id}`, kind: 'connector', x: r.x + r.w, y: r.y + r.h / 2, x2: hub.x, y2: cy, w: 0, h: 0 });
      for (const r of R) regions.push({ id: `c-${r.id}`, kind: 'connector', x: r.x, y: r.y + r.h / 2, x2: hub.x + hub.w, y2: cy, w: 0, h: 0 });
      regions.push(hub, ...L, ...R);
      return { regions, height: bottom + M };
    },
  },
  {
    id: 'flow',
    name: 'Zigzag flow',
    score: (f) => {
      const reasons = [`${Math.round(f.chain * 100)}% sequential links`];
      if (f.nUnits <= 8) reasons.push('short enough for a single flow');
      return { score: clamp(0.25 + 0.4 * f.chain + (f.nUnits <= 8 ? 0.2 : -0.1)), reasons };
    },
    build: (c) => {
      const regions: Region[] = [titleRegion()];
      const colW = (WIDTH - 2 * M - 60) / 2;
      let y = M + TITLE_H;
      const units = c.story_units;
      let prev: Region | null = null;
      for (let i = 0; i < units.length; i += 2) {
        const row = units.slice(i, i + 2);
        const h = Math.max(...row.map((u) => unitHeight(c, u.id, colW)));
        const reverse = (i / 2) % 2 === 1;
        const cells = row.map((u, j) => {
          const col = reverse ? 1 - j : j;
          return { id: `r-${u.id}`, kind: 'unit' as const, unitId: u.id, x: M + col * (colW + 60), y, w: colW, h };
        });
        for (const cell of cells) {
          if (prev) {
            const sameRow = prev.y === cell.y;
            regions.push(
              sameRow
                ? { id: `c-${cell.id}`, kind: 'connector', x: Math.min(prev.x, cell.x) + colW, y: y + h / 2, x2: Math.max(prev.x, cell.x), y2: y + h / 2, w: 0, h: 0 }
                : { id: `c-${cell.id}`, kind: 'connector', x: prev.x + colW / 2, y: prev.y + prev.h, x2: cell.x + colW / 2, y2: cell.y, w: 0, h: 0 },
            );
          }
          regions.push(cell);
          prev = cell;
        }
        y += h + 40;
      }
      return { regions, height: y + M - 40 };
    },
  },
  {
    id: 'hero',
    name: 'Hero number + list',
    score: (f) => {
      const reasons = f.valueFrac > 0 ? ['has a headline number to feature'] : ['no single headline number'];
      if (f.nUnits >= 4) reasons.push('enough supporting facts for the list');
      return { score: clamp(0.2 + 0.5 * Math.min(1, f.valueFrac * 2) + (f.nUnits >= 4 && f.nUnits <= 10 ? 0.2 : 0)), reasons };
    },
    build: (c) => {
      const regions: Region[] = [titleRegion()];
      const labels = c.insight_labels ?? [];
      const heroUnit =
        c.story_units.find((u) => labels.find((l) => l.unitId === u.id && (l.label === 'value' || l.label === 'proportion'))) ??
        c.story_units[0];
      let y = M + TITLE_H;
      if (heroUnit) {
        const h = Math.max(160, unitHeight(c, heroUnit.id, WIDTH - 2 * M));
        regions.push({ id: `r-${heroUnit.id}`, kind: 'unit', unitId: heroUnit.id, x: M, y, w: WIDTH - 2 * M, h });
        y += h + GAP;
      }
      const rest = c.story_units.filter((u) => u !== heroUnit);
      const w = (WIDTH - 2 * M - 2 * GAP) / 3;
      for (let i = 0; i < rest.length; i += 3) {
        const row = rest.slice(i, i + 3);
        const h = Math.max(...row.map((u) => unitHeight(c, u.id, w)));
        row.forEach((u, j) => regions.push({ id: `r-${u.id}`, kind: 'unit', unitId: u.id, x: M + j * (w + GAP), y, w, h }));
        y += h + GAP;
      }
      return { regions, height: y + M - GAP };
    },
  },
];

/** [tool_1 evaluate] */
export function evaluateLayouts(c: LayoutContent): LayoutRanking[] {
  const f = features(c);
  return TEMPLATES.map((t) => {
    const { score, reasons } = t.score(f);
    return { templateId: t.id, templateName: t.name, score: Math.round(score * 100) / 100, reasons };
  }).sort((a, b) => b.score - a.score);
}

/** [tool_2 generate] — blueprints for the top-ranked templates */
export function generateBlueprints(c: LayoutContent, rankings: LayoutRanking[], k = 4): Blueprint[] {
  return rankings.slice(0, k).map((r) => {
    const t = TEMPLATES.find((x) => x.id === r.templateId)!;
    const { regions, height } = t.build(c);
    return { templateId: t.id, templateName: t.name, width: WIDTH, height: Math.ceil(height), regions };
  });
}
