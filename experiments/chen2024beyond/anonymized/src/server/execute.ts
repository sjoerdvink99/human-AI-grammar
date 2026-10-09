// [tool execute] r5_3 → r6_1: runs analysis specs over a dataset.
import type { AnalysisSpec, ExecResult } from "../shared/types";
import { AGGS, FILTER_OPS } from "../shared/types";
import type { Dataset, Row } from "./data";

function aggregate(values: number[], agg: AnalysisSpec["agg"]): number {
  if (agg === "count") return values.length;
  if (values.length === 0) return NaN;
  switch (agg) {
    case "sum": return values.reduce((a, b) => a + b, 0);
    case "mean": return values.reduce((a, b) => a + b, 0) / values.length;
    case "min": return Math.min(...values);
    case "max": return Math.max(...values);
    case "median": {
      const s = [...values].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
    }
  }
}

function matches(row: Row, f: AnalysisSpec["filters"][number]): boolean {
  const v = row[f.column];
  const target = typeof v === "number" ? Number(f.value) : String(f.value);
  const a = typeof v === "boolean" ? String(v) : v;
  switch (f.op) {
    case "=": return a == target;
    case "!=": return a != target;
    case ">": return a > target;
    case ">=": return a >= target;
    case "<": return a < target;
    case "<=": return a <= target;
  }
}

/** Throws if the spec does not fit the dataset schema. */
export function validateSpec(spec: AnalysisSpec, ds: Dataset): void {
  const cols = new Map(ds.info.columns.map((c) => [c.name, c.type]));
  if (!AGGS.includes(spec.agg)) throw new Error(`unknown aggregation "${spec.agg}"`);
  if (spec.agg !== "count") {
    if (!spec.metricColumn || !cols.has(spec.metricColumn)) throw new Error(`unknown metric column "${spec.metricColumn}"`);
    if (cols.get(spec.metricColumn) !== "number") throw new Error(`metric column "${spec.metricColumn}" is not numeric`);
  }
  if (spec.groupBy && !cols.has(spec.groupBy)) throw new Error(`unknown group-by column "${spec.groupBy}"`);
  for (const f of spec.filters ?? []) {
    if (!cols.has(f.column)) throw new Error(`unknown filter column "${f.column}"`);
    if (!FILTER_OPS.includes(f.op)) throw new Error(`unknown filter op "${f.op}"`);
  }
}

export function describeSpec(spec: AnalysisSpec): string {
  const what = spec.agg === "count" ? "count of rows" : `${spec.agg} ${spec.metricColumn}`;
  const by = spec.groupBy ? ` by ${spec.groupBy}` : "";
  const where = spec.filters?.length ? ` where ${spec.filters.map((f) => `${f.column} ${f.op} ${f.value}`).join(" and ")}` : "";
  return what + by + where;
}

export function executeSpec(spec: AnalysisSpec, ds: Dataset): ExecResult {
  const base = { specId: spec.id, title: spec.title, description: describeSpec(spec) };
  try {
    validateSpec(spec, ds);
    const rows = ds.rows.filter((r) => (spec.filters ?? []).every((f) => matches(r, f)));
    if (rows.length === 0) throw new Error("filters match no rows");
    const val = (r: Row) => (spec.metricColumn ? Number(r[spec.metricColumn]) : 1);
    const groups = new Map<string, number[]>();
    for (const r of rows) {
      const g = spec.groupBy ? String(r[spec.groupBy]) : "all";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g)!.push(val(r));
    }
    let out = [...groups.entries()].map(([group, vs]) => ({ group, value: round(aggregate(vs, spec.agg)), n: vs.length }));
    out.sort((a, b) => (spec.sort === "asc" ? a.value - b.value : b.value - a.value));
    out = out.slice(0, Math.max(1, Math.min(spec.limit || 10, 20)));
    return { ...base, rows: out, overall: { value: round(aggregate(rows.map(val), spec.agg)), n: rows.length } };
  } catch (e) {
    return { ...base, rows: [], overall: { value: NaN, n: 0 }, error: (e as Error).message };
  }
}

const round = (x: number) => Math.round(x * 100) / 100;
