// Part of tool_1 (data handlers): selection filtering and selection-context capture.
// Shared so the client (views) and the server (model context) use the same logic.
import type { FieldStats, Review, Selection, SelectionContext, ViewId } from "./types.ts";

export function stats(xs: number[]): FieldStats {
  if (!xs.length) return { mean: NaN, median: NaN, min: NaN, max: NaN };
  const s = [...xs].sort((a, b) => a - b);
  const r = (x: number) => Math.round(x * 100) / 100;
  return {
    mean: r(s.reduce((a, b) => a + b, 0) / s.length),
    median: r(s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2),
    min: s[0],
    max: s[s.length - 1],
  };
}

function counts(rows: Review[], f: "city" | "category"): Record<string, number> {
  return rows.reduce<Record<string, number>>((acc, r) => ((acc[r[f]] = (acc[r[f]] ?? 0) + 1), acc), {});
}

export function matchesFilter(r: Review, f: Selection["filter"]): boolean {
  if (f.price && (r.price < f.price[0] || r.price > f.price[1])) return false;
  if (f.rating && (r.rating < f.rating[0] || r.rating > f.rating[1])) return false;
  if (f.city && f.city.length && !f.city.includes(r.city)) return false;
  if (f.date && (r.date < f.date[0] || r.date > f.date[1])) return false;
  return true;
}

export function applyFilter(data: Review[], f: Selection["filter"]): number[] {
  return data.filter((r) => matchesFilter(r, f)).map((r) => r.id);
}

/** [tool_1 execute] (second half): current_selection → selection_context */
export function captureSelectionContext(data: Review[], sel: Selection, visibleViews: ViewId[]): SelectionContext {
  const ids = new Set(sel.ids);
  const rows = data.filter((r) => ids.has(r.id));
  const summarize = (rs: Review[]) => ({
    price: stats(rs.map((r) => r.price)),
    rating: stats(rs.map((r) => r.rating)),
    cityCounts: counts(rs, "city"),
    categoryCounts: counts(rs, "category"),
  });
  const { ids: _ids, ...rest } = sel;
  void _ids;
  return {
    selection: { ...rest, count: rows.length },
    total: data.length,
    selected: summarize(rows),
    overall: summarize(data),
    visibleViews,
    sampleTexts: rows.slice(0, 12).map((r) => ({ id: r.id, text: r.text, rating: r.rating, city: r.city })),
  };
}
