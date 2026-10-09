// Deterministic [tool …] steps shared by server (process 1) and client (process 5).
import {
  BBox,
  Criteria,
  FEATURE_LABELS,
  FEATURE_NAMES,
  FeatureName,
  Level,
  LEVEL_SPAN,
  Region,
  RegionDescription,
  RegionRank,
  RegionSet,
  Tile,
  TileFeatures,
  TilePriority,
  TileScore,
  TileTable,
} from './types.ts';

const LEVELS: Level[] = ['coarse', 'medium', 'fine'];

/** [tool compose]: r1 + r2* + r3* + r4* + r5* -> r6 (tabular). */
export function composeTable(
  tiles: Tile[],
  features: TileFeatures[],
  scores: TileScore[],
  priorities: TilePriority[],
): TileTable {
  const f = new Map(features.map((x) => [x.tileId, x.values]));
  const s = new Map(scores.map((x) => [x.tileId, x]));
  const p = new Map(priorities.map((x) => [x.tileId, x.priority]));
  return tiles.map((t) => ({
    tileId: t.id,
    row: t.row,
    col: t.col,
    features: f.get(t.id)!,
    interest: s.get(t.id)?.interest ?? 0,
    reason: s.get(t.id)?.reason ?? '',
    priority: p.get(t.id) ?? 0,
  }));
}

export function regionId(level: Level, row: number, col: number) {
  return `${level}_${row}_${col}`;
}

/** Every possible window at a level (sliding, stride 1). */
export function allWindows(level: Level, grid: number): { row: number; col: number; span: number }[] {
  const span = Math.min(LEVEL_SPAN[level], grid);
  const out = [];
  for (let r = 0; r + span <= grid; r++) for (let c = 0; c + span <= grid; c++) out.push({ row: r, col: c, span });
  return out;
}

export function contains(outer: { row: number; col: number; span: number }, inner: { row: number; col: number; span: number }) {
  return (
    inner.row >= outer.row &&
    inner.col >= outer.col &&
    inner.row + inner.span <= outer.row + outer.span &&
    inner.col + inner.span <= outer.col + outer.span
  );
}

function windowTiles(table: TileTable, w: { row: number; col: number; span: number }) {
  return table.filter((t) => contains(w, { row: t.row, col: t.col, span: 1 }));
}

function windowScore(table: TileTable, w: { row: number; col: number; span: number }) {
  const ts = windowTiles(table, w);
  return ts.reduce((a, t) => a + t.priority, 0) / Math.max(1, ts.length);
}

function passesFeature(table: TileTable, w: { row: number; col: number; span: number }, crit: Criteria) {
  if (!crit.minFeature) return true;
  const { feature, value } = crit.minFeature;
  // at least one tile inside the window must reach the feature minimum
  return windowTiles(table, w).some((t) => t.features[feature] >= value);
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/**
 * [tool select]: r6 + r5* (+ r21) -> r7* (coarse) + r8* (medium) + r9* (fine).
 * Coarse: global top-K windows passing the criteria. Medium/fine: per parent, top-K contained windows
 * passing the criteria. If nothing passes, the single best window (globally for coarse, per parent
 * otherwise) is kept so navigation never dead-ends.
 */
export function selectRegions(table: TileTable, grid: number, crit: Criteria, version: number): RegionSet {
  const result: RegionSet = { version, coarse: [], medium: [], fine: [] };
  let parents: Region[] | null = null;
  for (const level of LEVELS) {
    const candidates = allWindows(level, grid).map((w) => ({
      ...w,
      score: round(windowScore(table, w)),
      ok: windowScore(table, w) >= crit.minScore && passesFeature(table, w, crit),
    }));
    const chosen = new Map<string, Region>();
    if (!parents) {
      const sorted = [...candidates].sort((a, b) => b.score - a.score);
      let picks = sorted.filter((c) => c.ok).slice(0, crit.topK);
      if (picks.length === 0 && sorted.length) picks = [sorted[0]];
      picks.forEach((c) => chosen.set(regionId(level, c.row, c.col), { id: regionId(level, c.row, c.col), level, row: c.row, col: c.col, span: c.span, score: c.score, parentId: null }));
    } else {
      for (const p of parents) {
        const inside = candidates.filter((c) => contains(p, c)).sort((a, b) => b.score - a.score);
        let picks = inside.filter((c) => c.ok).slice(0, crit.topK);
        if (picks.length === 0 && inside.length) picks = [inside[0]];
        for (const c of picks) {
          const id = regionId(level, c.row, c.col);
          if (!chosen.has(id)) chosen.set(id, { id, level, row: c.row, col: c.col, span: c.span, score: c.score, parentId: p.id });
        }
      }
    }
    const list = [...chosen.values()];
    result[level] = list;
    parents = list;
  }
  return result;
}

/** [tool rank]: r7* + r8* + r9* -> r10* (rank within level, 1 = highest score). */
export function rankRegions(regions: RegionSet): RegionRank[] {
  const out: RegionRank[] = [];
  for (const level of LEVELS) {
    [...regions[level]]
      .sort((a, b) => b.score - a.score || a.row - b.row || a.col - b.col)
      .forEach((r, i) => out.push({ regionId: r.id, level, rank: i + 1, score: r.score }));
  }
  return out;
}

function locationName(row: number, col: number, span: number, grid: number) {
  const cy = (row + span / 2) / grid;
  const cx = (col + span / 2) / grid;
  const v = cy < 0.4 ? 'top' : cy > 0.6 ? 'bottom' : 'middle';
  const h = cx < 0.4 ? 'left' : cx > 0.6 ? 'right' : 'center';
  return v === 'middle' && h === 'center' ? 'center' : `${v}-${h}`;
}

/**
 * [tool translate]: regions + r10* + r6 -> r11* (language). Descriptions are produced for every
 * window at every level, so regions re-selected in process 5 already have text (r11 is carried, not recomputed).
 */
export function describeRegions(table: TileTable, grid: number): RegionDescription[] {
  const out: RegionDescription[] = [];
  for (const level of LEVELS) {
    for (const w of allWindows(level, grid)) {
      const ts = windowTiles(table, w);
      const mean = windowScore(table, w);
      const max = Math.max(...ts.map((t) => t.priority));
      const featMeans = FEATURE_NAMES.map((f) => ({ f, v: ts.reduce((a, t) => a + t.features[f], 0) / ts.length })).sort((a, b) => b.v - a.v);
      const top = featMeans.slice(0, 2).map((x) => `${FEATURE_LABELS[x.f]} ${x.v.toFixed(2)}`).join(', ');
      const best = [...ts].sort((a, b) => b.priority - a.priority)[0];
      const rows = w.span === 1 ? `row ${w.row + 1}, col ${w.col + 1}` : `rows ${w.row + 1}–${w.row + w.span}, cols ${w.col + 1}–${w.col + w.span}`;
      const levelName = level[0].toUpperCase() + level.slice(1);
      let text = `${levelName} region at the ${locationName(w.row, w.col, w.span, grid)} (${rows}). Mean priority ${mean.toFixed(2)}`;
      if (w.span > 1) text += `, peak ${max.toFixed(2)} in tile r${best.row + 1}c${best.col + 1}`;
      text += `. Strongest features: ${top}.`;
      if (best.reason) text += ` Note: ${best.reason}`;
      out.push({ regionId: regionId(level, w.row, w.col), text });
    }
  }
  return out;
}

/** Pixel bounding box of a region in r1. */
export function regionBBox(r: { row: number; col: number; span: number }, grid: number, width: number, height: number): BBox {
  const x0 = Math.floor((r.col * width) / grid);
  const y0 = Math.floor((r.row * height) / grid);
  const x1 = Math.floor(((r.col + r.span) * width) / grid);
  const y1 = Math.floor(((r.row + r.span) * height) / grid);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function featureLabel(f: FeatureName) {
  return FEATURE_LABELS[f];
}
