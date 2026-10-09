// Deterministic tool steps (no model). Shared by the client and the server.
import type {
  AnalysisRequest, AnalysisResult, Cell, ChartSpec, ColType, ColumnContrast, ColumnProfile,
  DashboardSpec, DataProfile, DataSelection, ExtractedViews, Row, SelectionSummary,
} from "./types";

const num = (v: Cell): number | null => {
  if (v === null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
};
const isDateLike = (s: string) => /^\d{4}-\d{2}(-\d{2})?([T ][\d:.]+Z?)?$/.test(s);
export const toTime = (v: Cell): number | null => {
  if (v === null || v === "") return null;
  const t = Date.parse(String(v));
  return Number.isFinite(t) ? t : null;
};
const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const variance = (a: number[]) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1);
};
const round = (x: number, d = 3) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : x);

/** Converts raw CSV strings to numbers where a whole column is numeric. */
export function coerceRows(rows: Record<string, string>[]): Row[] {
  if (!rows.length) return [];
  const cols = Object.keys(rows[0]);
  const numeric = new Set(
    cols.filter((c) => rows.every((r) => r[c] === "" || r[c] == null || Number.isFinite(Number(r[c])))),
  );
  return rows.map((r) => {
    const o: Row = {};
    for (const c of cols) {
      const v = r[c];
      o[c] = v === "" || v == null ? null : numeric.has(c) ? Number(v) : v;
    }
    return o;
  });
}

/** Builds r1 (the dataset profile) from r6. */
export function profileData(name: string, rows: Row[]): DataProfile {
  const cols = rows.length ? Object.keys(rows[0]) : [];
  const columns: ColumnProfile[] = cols.map((c) => {
    const vals = rows.map((r) => r[c]).filter((v) => v !== null && v !== "");
    const missing = rows.length - vals.length;
    const distinct = new Set(vals.map(String)).size;
    let type: ColType = "nominal";
    if (vals.length && vals.every((v) => typeof v === "number")) type = "quantitative";
    else if (vals.length && vals.every((v) => typeof v === "string" && isDateLike(v))) type = "temporal";
    const p: ColumnProfile = { name: c, type, distinct, missing };
    if (type === "quantitative") {
      const ns = vals as number[];
      p.min = Math.min(...ns);
      p.max = Math.max(...ns);
      p.mean = round(mean(ns));
      p.std = round(Math.sqrt(variance(ns)));
    } else if (type === "temporal") {
      const s = (vals as string[]).slice().sort();
      p.min = s[0];
      p.max = s[s.length - 1];
    } else {
      const counts = new Map<string, number>();
      for (const v of vals) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
      p.topValues = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([value, count]) => ({ value, count }));
    }
    return p;
  });
  return { name, rowCount: rows.length, columns };
}

export const colType = (profile: DataProfile, field: string): ColType | undefined =>
  profile.columns.find((c) => c.name === field)?.type;

/** Checks the fields of a chart spec against r1, and repairs what it can. Returns null if it cannot be used. */
export function validateChartSpec(spec: ChartSpec, profile: DataProfile): ChartSpec | null {
  const xt = colType(profile, spec.x);
  if (!xt) return null;
  let { y, aggregate, color, mark } = spec;
  if (y && colType(profile, y) !== "quantitative") y = null;
  if (color && !colType(profile, color)) color = null;
  if (!y && aggregate !== "count") aggregate = "count";
  if (aggregate === "none" && !(mark === "point" || mark === "tick")) aggregate = y ? "mean" : "count";
  if (mark === "arc" && xt !== "nominal") mark = "bar";
  return { ...spec, y, aggregate, color, mark };
}

/** Initial r8: a deterministic dashboard derived from r1. */
export function initialDashboard(profile: DataProfile): DashboardSpec {
  const views: DashboardSpec["views"] = [];
  const temporal = profile.columns.filter((c) => c.type === "temporal");
  const nominal = profile.columns.filter((c) => c.type === "nominal" && c.distinct > 1 && c.distinct <= 15);
  const quant = profile.columns.filter((c) => c.type === "quantitative" && c.distinct > 1);
  if (temporal[0]) views.push({ id: "v1", spec: { title: `Records over ${temporal[0].name}`, rationale: "", mark: "line", x: temporal[0].name, y: null, aggregate: "count", color: null } });
  for (const c of nominal.slice(0, 3)) views.push({ id: `v${views.length + 1}`, spec: { title: `Records by ${c.name}`, rationale: "", mark: "bar", x: c.name, y: null, aggregate: "count", color: null } });
  for (const c of quant.slice(0, 6 - views.length)) views.push({ id: `v${views.length + 1}`, spec: { title: `Distribution of ${c.name}`, rationale: "", mark: "bar", x: c.name, y: null, aggregate: "count", color: null } });
  return { title: `${profile.name} dashboard`, views };
}

/** Whether a row falls inside the r9 selection. */
export function rowInSelection(row: Row, sel: DataSelection, profile: DataProfile): boolean {
  const v = row[sel.field];
  if (sel.kind === "point") return !!sel.values?.includes(String(v));
  if (!sel.range) return true;
  const t = colType(profile, sel.field) === "temporal" ? toTime(v) : num(v);
  if (t === null) return false;
  const [a, b] = sel.range[0] <= sel.range[1] ? sel.range : [sel.range[1], sel.range[0]];
  return t >= a && t <= b;
}

export function describeSelection(sel: DataSelection, profile: DataProfile): string {
  if (sel.kind === "point") return `${sel.field} ∈ {${(sel.values ?? []).join(", ")}}`;
  const [a, b] = sel.range ?? [NaN, NaN];
  if (colType(profile, sel.field) === "temporal")
    return `${sel.field} between ${new Date(a).toISOString().slice(0, 10)} and ${new Date(b).toISOString().slice(0, 10)}`;
  return `${sel.field} between ${round(a, 2)} and ${round(b, 2)}`;
}

/** tool_1 execute (part): builds r10 from r6 and the r9 selection. */
export function summarizeSelection(rows: Row[], profile: DataProfile, sel: DataSelection): SelectionSummary {
  const inside = rows.filter((r) => rowInSelection(r, sel, profile));
  const outside = rows.filter((r) => !rowInSelection(r, sel, profile));
  const contrasts: ColumnContrast[] = profile.columns
    .filter((c) => c.name !== sel.field && c.type !== "temporal")
    .map((c) => {
      if (c.type === "quantitative") {
        const vin = inside.map((r) => num(r[c.name])).filter((x): x is number => x !== null);
        const vout = outside.map((r) => num(r[c.name])).filter((x): x is number => x !== null);
        return { column: c.name, type: c.type, meanIn: round(mean(vin)), meanOut: round(mean(vout)) };
      }
      const share = (rs: Row[], v: string) => (rs.length ? rs.filter((r) => String(r[c.name]) === v).length / rs.length : 0);
      const values = (c.topValues ?? []).slice(0, 5).map((t) => t.value);
      return { column: c.name, type: c.type, topIn: values.map((v) => ({ value: v, shareIn: round(share(inside, v)), shareOut: round(share(outside, v)) })) };
    });
  return {
    selection: sel,
    description: describeSelection(sel, profile),
    count: inside.length,
    share: rows.length ? round(inside.length / rows.length) : 0,
    contrasts,
  };
}

// --- tool_2: statistical analyses -------------------------------------------------------------

function erfc(x: number) {
  // Abramowitz–Stegun 7.1.26
  const z = Math.abs(x);
  const t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
/** Two-sided p-value of a z statistic (normal approximation). */
const pNormal = (z: number) => erfc(Math.abs(z) / Math.SQRT2);

function pearson(xs: number[], ys: number[]) {
  const mx = mean(xs), my = mean(ys);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : NaN;
}

/** tool_2 execute: runs each r11 request on r6 and returns r12. */
export function runAnalyses(rows: Row[], profile: DataProfile, sel: DataSelection, requests: AnalysisRequest[]): AnalysisResult[] {
  const inside = rows.filter((r) => rowInSelection(r, sel, profile));
  const outside = rows.filter((r) => !rowInSelection(r, sel, profile));
  const out: AnalysisResult[] = [];
  for (const req of requests) {
    const t = colType(profile, req.column);
    if (req.kind === "compare_mean" && t === "quantitative") {
      const a = inside.map((r) => num(r[req.column])).filter((x): x is number => x !== null);
      const b = outside.map((r) => num(r[req.column])).filter((x): x is number => x !== null);
      if (a.length < 2 || b.length < 2) continue;
      const ma = mean(a), mb = mean(b), va = variance(a), vb = variance(b);
      const se = Math.sqrt(va / a.length + vb / b.length);
      const z = se ? (ma - mb) / se : 0;
      const pooled = Math.sqrt((va + vb) / 2);
      const d = pooled ? (ma - mb) / pooled : 0;
      out.push({
        request: req,
        summary: `Mean ${req.column} is ${round(ma, 2)} in the selection vs ${round(mb, 2)} elsewhere (d = ${round(d, 2)}, p ≈ ${round(pNormal(z), 4)}).`,
        stats: { meanIn: round(ma), meanOut: round(mb), cohensD: round(d), z: round(z), p: round(pNormal(z), 5), nIn: a.length, nOut: b.length },
      });
    } else if (req.kind === "compare_distribution" && t === "nominal") {
      const cats = [...new Set(rows.map((r) => String(r[req.column])))];
      let chi = 0;
      const lifts: { value: string; shareIn: number; shareOut: number; lift: number }[] = [];
      for (const c of cats) {
        const oi = inside.filter((r) => String(r[req.column]) === c).length;
        const oo = outside.filter((r) => String(r[req.column]) === c).length;
        const tot = oi + oo;
        const ei = (tot * inside.length) / rows.length, eo = (tot * outside.length) / rows.length;
        if (ei > 0) chi += (oi - ei) ** 2 / ei;
        if (eo > 0) chi += (oo - eo) ** 2 / eo;
        const si = inside.length ? oi / inside.length : 0, so = outside.length ? oo / outside.length : 0;
        lifts.push({ value: c, shareIn: si, shareOut: so, lift: so ? si / so : si ? Infinity : 1 });
      }
      const dof = Math.max(1, cats.length - 1);
      // Wilson–Hilferty approximation of the chi-square tail
      const zc = (Math.cbrt(chi / dof) - (1 - 2 / (9 * dof))) / Math.sqrt(2 / (9 * dof));
      const p = pNormal(zc) / 2;
      const top = lifts.sort((a, b) => Math.abs(b.shareIn - b.shareOut) - Math.abs(a.shareIn - a.shareOut))[0];
      const cramer = Math.sqrt(chi / (rows.length * Math.max(1, Math.min(cats.length, 2) - 1)));
      out.push({
        request: req,
        summary: top
          ? `${req.column} differs from the rest (χ² = ${round(chi, 1)}, df = ${dof}, p ≈ ${round(p, 4)}); biggest shift: "${top.value}" is ${round(top.shareIn * 100, 1)}% inside vs ${round(top.shareOut * 100, 1)}% outside.`
          : `${req.column}: no categories.`,
        stats: { chi2: round(chi), df: dof, p: round(p, 5), cramersV: round(cramer), topValue: top?.value ?? "", topShareIn: round(top?.shareIn ?? 0), topShareOut: round(top?.shareOut ?? 0) },
      });
    } else if (req.kind === "correlation" && t === "quantitative" && req.column2 && colType(profile, req.column2) === "quantitative") {
      const pairs = (rs: Row[]) => rs.map((r) => [num(r[req.column]), num(r[req.column2!])]).filter((p): p is [number, number] => p[0] !== null && p[1] !== null);
      const pi = pairs(inside), pa = pairs(rows);
      if (pi.length < 3) continue;
      const ri = pearson(pi.map((p) => p[0]), pi.map((p) => p[1]));
      const ra = pearson(pa.map((p) => p[0]), pa.map((p) => p[1]));
      out.push({
        request: req,
        summary: `Correlation of ${req.column} and ${req.column2} is r = ${round(ri, 2)} in the selection vs r = ${round(ra, 2)} overall.`,
        stats: { rIn: round(ri), rAll: round(ra), nIn: pi.length },
      });
    }
  }
  return out;
}

// --- tool_1 extract: what a view shows --------------------------------------------------------

/** Aggregates r6 the way a chart spec does, so a model can read what the chart shows. */
export function aggregateForChart(rows: Row[], spec: ChartSpec, profile: DataProfile, limit = 24): Record<string, Cell>[] {
  const xt = colType(profile, spec.x);
  const keyOf = (r: Row): string | null => {
    const v = r[spec.x];
    if (v === null) return null;
    if (xt === "temporal") return String(v).slice(0, 7); // year-month
    if (xt === "quantitative") {
      const c = profile.columns.find((c) => c.name === spec.x)!;
      const lo = Number(c.min), hi = Number(c.max);
      const w = (hi - lo) / 10 || 1;
      const b = Math.min(9, Math.floor((Number(v) - lo) / w));
      return `${round(lo + b * w, 2)}–${round(lo + (b + 1) * w, 2)}`;
    }
    return String(v);
  };
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = keyOf(r);
    if (k === null) continue;
    const key = spec.color ? `${k}|${r[spec.color]}` : k;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(r);
  }
  const yName = spec.aggregate === "count" || !spec.y ? "count" : `${spec.aggregate}_${spec.y}`;
  const out = [...groups.entries()].map(([key, rs]) => {
    const [k, c] = key.split("|");
    const ys = spec.y ? rs.map((r) => num(r[spec.y!])).filter((x): x is number => x !== null) : [];
    let y: number;
    if (spec.aggregate === "count" || !spec.y) y = rs.length;
    else if (spec.aggregate === "sum") y = ys.reduce((s, x) => s + x, 0);
    else if (spec.aggregate === "median") y = ys.slice().sort((a, b) => a - b)[Math.floor(ys.length / 2)] ?? NaN;
    else y = mean(ys);
    const o: Record<string, Cell> = { [spec.x]: k, [yName]: round(y, 2) };
    if (spec.color) o[spec.color] = c;
    return o;
  });
  if (xt === "nominal") out.sort((a, b) => Number(b[yName]) - Number(a[yName]));
  else out.sort((a, b) => String(a[spec.x]).localeCompare(String(b[spec.x]), undefined, { numeric: true }));
  return out.slice(0, limit);
}

/** tool_1 extract: builds r24 from r8 and the r23 selection of view ids. */
export function extractViews(dashboard: DashboardSpec, viewIds: string[], rows: Row[], profile: DataProfile): ExtractedViews {
  const views = dashboard.views
    .filter((v) => viewIds.includes(v.id))
    .map((v) => ({ id: v.id, spec: v.spec, data: aggregateForChart(rows, v.spec, profile) }));
  return { title: dashboard.title, views };
}

/** Rows as compact CSV, for model context. */
export function rowsToCsv(rows: Row[], max = 300): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const step = Math.max(1, Math.ceil(rows.length / max));
  const sample = rows.filter((_, i) => i % step === 0);
  const esc = (v: Cell) => (v === null ? "" : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [cols.join(","), ...sample.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
}
