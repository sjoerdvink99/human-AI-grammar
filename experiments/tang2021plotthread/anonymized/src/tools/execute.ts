// [tool execute] — deterministic code that turns records into visuals.
import type { ChartData, ChartSpec, Dataset, Filter, PatternMatch, PatternQuery, Point, Row, Series, Visual } from "../types";

let counter = 0;
export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

export function fieldType(ds: Dataset, name: string | null) {
  return ds.fields.find((f) => f.name === name)?.type;
}

export function applyFilters(rows: Row[], filters: Filter[] | undefined): Row[] {
  if (!filters?.length) return rows;
  return rows.filter((r) =>
    filters.every((f) => {
      const v = r[f.field];
      if ("in" in f) return f.in.includes(String(v));
      return typeof v === "number" && v >= f.min && v <= f.max;
    }),
  );
}

function aggregate(values: number[], agg: ChartSpec["aggregate"]): number {
  if (agg === "count") return values.length;
  if (!values.length) return 0;
  const sum = values.reduce((a, b) => a + b, 0);
  return agg === "mean" ? sum / values.length : sum;
}

/** Compute series for a spec. */
export function computeChartData(spec: ChartSpec, ds: Dataset): ChartData {
  const xt = fieldType(ds, spec.x);
  const xType: ChartData["xType"] = xt === "number" ? "quantitative" : xt === "date" ? "temporal" : "nominal";
  const rows = applyFilters(ds.rows, spec.filters).filter((r) => r[spec.x] !== null && r[spec.x] !== undefined);
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = spec.color ? String(r[spec.color] ?? "∅") : spec.y ?? "count";
    if (spec.onlySeries && !spec.onlySeries.includes(key)) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  const agg = spec.y === null ? "count" : spec.aggregate;
  const series: Series[] = [];
  for (const [key, grs] of groups) {
    let points: Point[];
    if (agg === "none") {
      points = grs
        .filter((r) => typeof r[spec.y!] === "number")
        .map((r) => ({ x: r[spec.x] as number | string, y: r[spec.y!] as number }));
    } else {
      const byX = new Map<string | number, number[]>();
      for (const r of grs) {
        const xv = r[spec.x] as string | number;
        if (!byX.has(xv)) byX.set(xv, []);
        if (agg === "count") byX.get(xv)!.push(1);
        else if (typeof r[spec.y!] === "number") byX.get(xv)!.push(r[spec.y!] as number);
      }
      points = [...byX].map(([x, vals]) => ({ x, y: aggregate(vals, agg) }));
    }
    if (xType !== "nominal") points.sort((a, b) => (a.x as number) - (b.x as number));
    series.push({ key, points });
  }
  if (xType === "nominal") {
    // keep a stable category order: by total descending, cap to 30 categories
    const totals = new Map<string, number>();
    for (const s of series) for (const p of s.points) totals.set(String(p.x), (totals.get(String(p.x)) ?? 0) + p.y);
    const order = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k]) => k);
    for (const s of series) {
      s.points = s.points.filter((p) => order.includes(String(p.x))).map((p) => ({ x: String(p.x), y: p.y }));
      s.points.sort((a, b) => order.indexOf(a.x as string) - order.indexOf(b.x as string));
    }
  }
  series.sort((a, b) => a.key.localeCompare(b.key));
  return { xType, series: series.slice(0, 20) };
}

export function executeChart(spec: ChartSpec, ds: Dataset, prefix = "chart"): Visual {
  return { id: newId(prefix), version: 1, spec, data: computeChartData(spec, ds), overrides: {} };
}

/** r1 → r2: the default overview chart. */
export function defaultSpec(ds: Dataset): ChartSpec {
  const xField = ds.fields.find((f) => f.type === "date") ?? ds.fields.find((f) => f.type === "number");
  const yField = ds.fields.find((f) => f.type === "number" && f.name !== xField?.name);
  const strings = ds.fields.filter((f) => f.type === "string");
  // the group: the string field with the most distinct values up to 20
  let group: string | null = null;
  let best = 0;
  for (const f of strings) {
    const n = new Set(ds.rows.map((r) => r[f.name])).size;
    if (n > best && n <= 20) {
      best = n;
      group = f.name;
    }
  }
  if (!xField || !yField) throw new Error("The overview needs at least one date/number field and one other number field.");
  return {
    id: newId("spec"),
    title: `${yField.name} over ${xField.name}${group ? ` by ${group}` : ""}`,
    mark: "line",
    x: xField.name,
    y: yField.name,
    color: group,
    aggregate: "mean",
  };
}

// ---------- pattern search (r4 → r5) ----------

export const SHAPE_LEN = 32;

export function resample(xs: number[], ys: number[], x0: number, x1: number, n = SHAPE_LEN): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = x0 + ((x1 - x0) * i) / (n - 1);
    let j = 0;
    while (j < xs.length - 2 && xs[j + 1] < x) j++;
    const xa = xs[j], xb = xs[j + 1] ?? xs[j];
    const t = xb === xa ? 0 : Math.min(1, Math.max(0, (x - xa) / (xb - xa)));
    out.push(ys[j] + t * ((ys[j + 1] ?? ys[j]) - ys[j]));
  }
  return out;
}

export function znorm(v: number[]): number[] {
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length);
  return v.map((x) => (sd < 1e-9 ? 0 : (x - m) / sd));
}

export function rankPatternMatches(q: PatternQuery, ds: Dataset): PatternMatch[] {
  const spec: ChartSpec = { id: "q", title: "", mark: "line", x: q.x, y: q.y, color: q.group, aggregate: "mean" };
  const data = computeChartData(spec, ds);
  const matches: PatternMatch[] = [];
  for (const s of data.series) {
    const pts = s.points.filter((p) => (p.x as number) >= q.xMin && (p.x as number) <= q.xMax);
    if (pts.length < 3) continue;
    const v = znorm(resample(pts.map((p) => p.x as number), pts.map((p) => p.y), q.xMin, q.xMax, q.shape.length));
    const d = Math.sqrt(v.reduce((a, x, i) => a + (x - q.shape[i]) ** 2, 0) / v.length);
    matches.push({ key: s.key, distance: +d.toFixed(3) });
  }
  return matches.sort((a, b) => a.distance - b.distance);
}

/** [tool execute] r4 → r5: chart of the best-matching series with the sketch overlaid. */
export function executePatternQuery(q: PatternQuery, ds: Dataset): { visual: Visual; matches: PatternMatch[] } {
  const matches = rankPatternMatches(q, ds);
  if (!matches.length) throw new Error("No series has enough points inside the sketched range.");
  const top = matches.slice(0, q.topK).map((m) => m.key);
  const spec: ChartSpec = {
    id: newId("spec"),
    title: `Best matches for sketched ${q.y} pattern`,
    mark: "line",
    x: q.x,
    y: q.y,
    color: q.group,
    aggregate: "mean",
    filters: [{ field: q.x, min: q.xMin, max: q.xMax }],
    onlySeries: q.group ? top : undefined,
    note: `Top ${top.length} of ${matches.length} series by shape distance`,
  };
  const visual = executeChart(spec, ds, "match");
  // overlay: sketch rescaled to the best match's mean / sd
  const best = visual.data.series.find((s) => s.key === top[0]) ?? visual.data.series[0];
  if (best) {
    const ys = best.points.map((p) => p.y);
    const m = ys.reduce((a, b) => a + b, 0) / ys.length;
    const sd = Math.sqrt(ys.reduce((a, b) => a + (b - m) ** 2, 0) / ys.length) || 1;
    visual.overlay = q.shape.map((z, i) => ({ x: q.xMin + ((q.xMax - q.xMin) * i) / (q.shape.length - 1), y: m + z * sd }));
  }
  return { visual, matches };
}
