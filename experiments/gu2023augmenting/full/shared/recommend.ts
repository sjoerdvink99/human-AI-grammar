// Deterministic "tool" steps of process 1 and process 5:
//   [tool compose]   composeCriteria
//   [tool select]    selectRecommendations
//   [tool rank]      rankRecommendations
//   [tool translate] explainRecommendations (verbal_explanations)
import type {
  CriteriaRow,
  MitosisDetection,
  Recommendations,
  RecommendationSettings,
  Region,
  Tile,
  TileAnalysis,
} from './types';

export const LOCAL_SPAN = 2; // a Local region is LOCAL_SPAN x LOCAL_SPAN tiles
export const MAX_LOCAL = 5;
export const MAX_HPF = 15;

/** [tool compose] tiles + cell_counts + proliferation_scores + mitosis_scores -> criteria */
export function composeCriteria(tiles: Tile[], analyses: TileAnalysis[], mitosis: MitosisDetection[]): CriteriaRow[] {
  const byTile = new Map(analyses.map((a) => [a.tileId, a]));
  return tiles.map((t) => {
    const a = byTile.get(t.id);
    return {
      tileId: t.id,
      x: t.x,
      y: t.y,
      w: t.w,
      h: t.h,
      cellCount: a?.cellCount ?? 0,
      proliferation: a?.proliferation ?? 0,
      tissue: a?.tissue ?? false,
      mitosisProbabilities: mitosis.filter((m) => m.tileId === t.id).map((m) => m.probability).sort((x, y) => y - x),
    };
  });
}

export function thresholdFor(settings: RecommendationSettings): number {
  // sensitivity 0 -> only p >= 0.9; sensitivity 1 -> p >= 0.1
  return +(0.9 - 0.8 * settings.sensitivity).toFixed(3);
}

interface TileScore {
  row: CriteriaRow;
  mitosisCount: number;
  score: number;
}

function scoreTiles(criteria: CriteriaRow[], settings: RecommendationSettings): Map<string, TileScore> {
  const thr = thresholdFor(settings);
  const counts = criteria.map((c) => c.mitosisProbabilities.filter((p) => p >= thr).length);
  const maxCells = Math.max(1, ...criteria.map((c) => c.cellCount));
  const maxMit = Math.max(1, ...counts);
  const wSum = settings.wCells + settings.wProlif + settings.wMitosis || 1;
  const out = new Map<string, TileScore>();
  criteria.forEach((c, i) => {
    const score = c.tissue
      ? (settings.wCells * (c.cellCount / maxCells) + settings.wProlif * c.proliferation + settings.wMitosis * (counts[i] / maxMit)) / wSum
      : 0;
    out.set(c.tileId, { row: c, mitosisCount: counts[i], score });
  });
  return out;
}

const tileKey = (col: number, row: number) => `c${col}r${row}`;

/** [tool select] criteria + mitosis_scores (+ settings) -> local / hpf / cell recommendations (unranked) */
export function selectRecommendations(
  criteria: CriteriaRow[],
  tiles: Tile[],
  mitosis: MitosisDetection[],
  settings: RecommendationSettings,
): Recommendations {
  const thr = thresholdFor(settings);
  const scores = scoreTiles(criteria, settings);
  const tileById = new Map(tiles.map((t) => [t.id, t]));
  const cols = Math.max(0, ...tiles.map((t) => t.col)) + 1;
  const rows = Math.max(0, ...tiles.map((t) => t.row)) + 1;

  // Cell recommendations: detections above the sensitivity threshold.
  const cells = mitosis.filter((m) => m.probability >= thr);

  // Local recommendations: greedy non-overlapping LOCAL_SPAN x LOCAL_SPAN windows.
  const span = Math.min(LOCAL_SPAN, cols, rows);
  const windows: Region[] = [];
  for (let r = 0; r + span <= rows; r++) {
    for (let c = 0; c + span <= cols; c++) {
      const ids: string[] = [];
      for (let dr = 0; dr < span; dr++) for (let dc = 0; dc < span; dc++) ids.push(tileKey(c + dc, r + dr));
      const ts = ids.map((id) => scores.get(id)).filter((s): s is TileScore => !!s);
      if (!ts.some((s) => s.row.tissue)) continue;
      const first = tileById.get(ids[0])!;
      const last = tileById.get(ids[ids.length - 1])!;
      windows.push(
        aggregate(`L-c${c}r${r}`, 'local', ts, first.x, first.y, last.x + last.w - first.x, last.y + last.h - first.y, ids),
      );
    }
  }
  windows.sort((a, b) => b.score - a.score);
  const local: Region[] = [];
  for (const w of windows) {
    if (local.length >= MAX_LOCAL) break;
    if (w.score <= 0) break;
    if (local.some((l) => overlaps(l, w))) continue;
    local.push(w);
  }

  // HPF recommendations: highest-scoring tissue tiles.
  const hpf = [...scores.values()]
    .filter((s) => s.row.tissue && s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_HPF)
    .map((s) => {
      const reg = aggregate(`H-${s.row.tileId}`, 'hpf', [s], s.row.x, s.row.y, s.row.w, s.row.h, [s.row.tileId]);
      reg.localId = local.find((l) => l.tileIds.includes(s.row.tileId))?.id;
      return reg;
    });

  return { local, hpf, cells, threshold: thr };
}

function aggregate(id: string, kind: Region['kind'], ts: TileScore[], x: number, y: number, w: number, h: number, tileIds: string[]): Region {
  const n = ts.length || 1;
  return {
    id,
    kind,
    x,
    y,
    w,
    h,
    tileIds,
    score: ts.reduce((s, t) => s + t.score, 0) / n,
    rank: 0,
    cellCount: ts.reduce((s, t) => s + t.row.cellCount, 0),
    proliferation: ts.reduce((s, t) => s + t.row.proliferation, 0) / n,
    mitosisCount: ts.reduce((s, t) => s + t.mitosisCount, 0),
    explanation: '',
  };
}

function overlaps(a: Region, b: Region) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** [tool rank] recommendations -> recommendation_ranks (priority order, 1 = first) */
export function rankRecommendations(rec: Recommendations): Recommendations {
  const rank = (list: Region[]) =>
    [...list].sort((a, b) => b.score - a.score || b.mitosisCount - a.mitosisCount).map((r, i) => ({ ...r, rank: i + 1 }));
  return { ...rec, local: rank(rec.local), hpf: rank(rec.hpf) };
}

function level(v: number, hi: number, mid: number): 'high' | 'moderate' | 'low' {
  return v >= hi ? 'high' : v >= mid ? 'moderate' : 'low';
}

/** [tool translate] ranked recommendations -> verbal_explanations */
export function explainRecommendations(rec: Recommendations, criteria: CriteriaRow[]): Recommendations {
  const tissue = criteria.filter((c) => c.tissue);
  const meanCells = tissue.reduce((s, c) => s + c.cellCount, 0) / Math.max(1, tissue.length);
  const explain = (r: Region): string => {
    const perTile = r.cellCount / r.tileIds.length;
    const parts: string[] = [];
    const mit = r.mitosisCount;
    parts.push(
      mit === 0
        ? 'no suspected mitoses above the current sensitivity'
        : `${mit} suspected mitotic figure${mit > 1 ? 's' : ''}`,
    );
    const cellLevel = level(perTile / Math.max(1, meanCells), 1.25, 0.8);
    parts.push(`${cellLevel === 'high' ? 'dense' : cellLevel === 'moderate' ? 'average' : 'sparse'} cellularity (~${Math.round(perTile)} nuclei per field)`);
    parts.push(`${level(r.proliferation, 0.66, 0.33)} proliferation probability (${r.proliferation.toFixed(2)})`);
    const lead =
      r.rank === 1 ? 'Top priority' : r.rank <= 3 ? 'High priority' : 'Recommended';
    return `${lead}: ${parts.join('; ')}.`;
  };
  return {
    ...rec,
    local: rec.local.map((r) => ({ ...r, explanation: explain(r) })),
    hpf: rec.hpf.map((r) => ({ ...r, explanation: explain(r) })),
  };
}

/** select -> rank -> translate, used both by process 1 and by process 5 (recompute after settings change). */
export function recommend(
  criteria: CriteriaRow[],
  tiles: Tile[],
  mitosis: MitosisDetection[],
  settings: RecommendationSettings,
): Recommendations {
  const selected = selectRecommendations(criteria, tiles, mitosis, settings);
  const ranked = rankRecommendations(selected);
  return explainRecommendations(ranked, criteria);
}
