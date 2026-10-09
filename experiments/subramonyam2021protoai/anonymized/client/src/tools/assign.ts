// [tool assign]: (r5 + r7 + r8*) -> r9  — deterministic findings attached to each chart.
import type { ChartLabel, Layout, Panel, Table } from "../../../shared/types.ts";
import { columnKind, toNumber } from "./columns.ts";

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));

function groupStats(table: Table, panel: Panel): Map<string, number> {
  const { x, y, aggregate } = panel.fields;
  const groups = new Map<string, number[]>();
  for (const r of table.rows) {
    const k = r[x!] === null || r[x!] === "" ? "(empty)" : String(r[x!]);
    const v = y ? toNumber(r[y]) : 1;
    if (!groups.has(k)) groups.set(k, []);
    if (v !== null) groups.get(k)!.push(v);
  }
  const out = new Map<string, number>();
  for (const [k, vs] of groups) {
    let val: number;
    if (aggregate === "count" || !y || panel.fields.mark === "histogram") val = vs.length;
    else if (aggregate === "sum") val = vs.reduce((a, b) => a + b, 0);
    else if (aggregate === "median") {
      const s = [...vs].sort((a, b) => a - b);
      val = s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN;
    } else val = vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : NaN;
    if (Number.isFinite(val)) out.set(k, val);
  }
  return out;
}

function pearson(xs: number[], ys: number[]): number {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sx = 0, sy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sx += (xs[i] - mx) ** 2;
    sy += (ys[i] - my) ** 2;
  }
  return sxy / Math.sqrt(sx * sy);
}

export function assignPanelLabels(table: Table, panel: Panel): ChartLabel[] {
  const { x, y, mark } = panel.fields;
  if (!x || !table.columns.includes(x)) return [];
  const L = (label: string, value: string): ChartLabel => ({ panelId: panel.id, label, value });
  const labels: ChartLabel[] = [L("rows", String(table.rows.length))];
  const missing = table.rows.filter((r) => [x, y].some((c) => c && (r[c] === null || r[c] === ""))).length;
  if (missing) labels.push(L("missing values", String(missing)));

  const xq = columnKind(table, x) === "quantitative";
  if (mark === "point" && y && xq && columnKind(table, y) === "quantitative") {
    const pairs = table.rows.map((r) => [toNumber(r[x]), toNumber(r[y])]).filter((p): p is [number, number] => p[0] !== null && p[1] !== null);
    if (pairs.length > 2) {
      const r = pearson(pairs.map((p) => p[0]), pairs.map((p) => p[1]));
      if (Number.isFinite(r)) labels.push(L("correlation (r)", fmt(r)), L("trend", Math.abs(r) < 0.2 ? "none" : r > 0 ? "positive" : "negative"));
    }
    return labels;
  }
  if (xq && (mark === "histogram" || !y)) {
    const vs = table.rows.map((r) => toNumber(r[x])).filter((v): v is number => v !== null);
    if (vs.length) {
      const mean = vs.reduce((a, b) => a + b, 0) / vs.length;
      labels.push(L(`mean ${x}`, fmt(mean)), L(`min ${x}`, fmt(Math.min(...vs))), L(`max ${x}`, fmt(Math.max(...vs))));
    }
    return labels;
  }
  const stats = [...groupStats(table, panel)].sort((a, b) => b[1] - a[1]);
  if (stats.length) {
    labels.push(L("groups", String(stats.length)));
    labels.push(L("highest", `${stats[0][0]} (${fmt(stats[0][1])})`));
    if (stats.length > 1) labels.push(L("lowest", `${stats[stats.length - 1][0]} (${fmt(stats[stats.length - 1][1])})`));
  }
  return labels;
}

/** r9 for the whole layout. */
export function assignLabels(table: Table, layout: Layout): ChartLabel[] {
  return layout.panels.flatMap((p) => assignPanelLabels(table, p));
}
