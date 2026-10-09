// Data transform tools from design.json (processes 10–12):
// tool_5 modify (updateMapping), tool_5 compose (orderTransforms / composeMapping),
// tool_5 select (selectEnabled), tool_4 execute (executeTransforms).
import type { Cell, DataTransform, MappedTransform, Row, WidgetTransformMapping } from "./types";

const FILTER_OPS = ["==", "!=", "<", "<=", ">", ">=", "in", "between", "contains"];
const AGG_OPS = ["count", "sum", "mean", "median", "min", "max"];

/** Validate one transform record coming out of a generated callback. Returns an error string or null. */
export function checkTransform(t: unknown, columns: string[]): string | null {
  if (!t || typeof t !== "object") return "transform is not an object";
  const x = t as any;
  const known = (f: unknown) => typeof f === "string" && columns.includes(f);
  switch (x.type) {
    case "filter":
      if (!known(x.field)) return `filter: unknown field "${x.field}"`;
      if (!FILTER_OPS.includes(x.op)) return `filter: unknown op "${x.op}"`;
      if ((x.op === "in" || x.op === "between") && !Array.isArray(x.value)) return `filter ${x.op}: value must be an array`;
      return null;
    case "sort":
      return known(x.field) ? null : `sort: unknown field "${x.field}"`;
    case "limit":
      return typeof x.n === "number" && x.n >= 0 ? null : "limit: n must be a non-negative number";
    case "aggregate":
      if (!Array.isArray(x.groupby) || !x.groupby.every(known)) return "aggregate: groupby must list dataset columns";
      if (!AGG_OPS.includes(x.op)) return `aggregate: unknown op "${x.op}"`;
      if (x.op !== "count" && !known(x.field)) return `aggregate: unknown field "${x.field}"`;
      return null;
    case "bin":
      if (!known(x.field)) return `bin: unknown field "${x.field}"`;
      return typeof x.step === "number" && x.step > 0 ? null : "bin: step must be a positive number";
    default:
      return `unknown transform type "${x.type}"`;
  }
}

/** tool_5 compose (P10) / tool_5 modify (P11): set one widget's transforms in the mapping,
 *  keeping the enabled flag of transforms that are unchanged at the same position. */
export function updateMapping(
  mapping: WidgetTransformMapping,
  widgetId: string,
  transforms: DataTransform[],
): WidgetTransformMapping {
  const prev = mapping[widgetId] ?? [];
  const next: MappedTransform[] = transforms.map((t, i) => ({
    transform: t,
    enabled: prev[i] && prev[i].transform.type === t.type ? prev[i].enabled : true,
  }));
  return { ...mapping, [widgetId]: next };
}

/** tool_5 compose: widget_transform_mapping -> ordered_transforms (widget order, then emission order). */
export function orderTransforms(
  mapping: WidgetTransformMapping,
  widgetOrder: string[],
): { widgetId: string; index: number; item: MappedTransform }[] {
  const out: { widgetId: string; index: number; item: MappedTransform }[] = [];
  const ids = [...widgetOrder.filter((id) => mapping[id]), ...Object.keys(mapping).filter((id) => !widgetOrder.includes(id))];
  for (const id of ids) mapping[id].forEach((item, index) => out.push({ widgetId: id, index, item }));
  return out;
}

/** tool_5 select: keep the enabled transforms (P12). */
export function selectEnabled(ordered: { item: MappedTransform }[]): DataTransform[] {
  return ordered.filter((o) => o.item.enabled).map((o) => o.item.transform);
}

function cmp(a: Cell, b: Cell): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  const da = Date.parse(String(a));
  const db = Date.parse(String(b));
  if (!isNaN(da) && !isNaN(db) && typeof a === "string" && typeof b === "string" && /\d{4}/.test(a)) return da - db;
  return String(a).localeCompare(String(b));
}

function median(xs: number[]): number {
  const s = xs.slice().sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function applyOne(rows: Row[], t: DataTransform): Row[] {
  switch (t.type) {
    case "filter": {
      const v = t.value;
      return rows.filter((r) => {
        const x = r[t.field];
        switch (t.op) {
          case "==": return x === v || String(x) === String(v);
          case "!=": return !(x === v || String(x) === String(v));
          case "<": return x !== null && cmp(x, v as Cell) < 0;
          case "<=": return x !== null && cmp(x, v as Cell) <= 0;
          case ">": return x !== null && cmp(x, v as Cell) > 0;
          case ">=": return x !== null && cmp(x, v as Cell) >= 0;
          case "in": return (v as Cell[]).map(String).includes(String(x));
          case "between": {
            const [lo, hi] = v as Cell[];
            return x !== null && cmp(x, lo) >= 0 && cmp(x, hi) <= 0;
          }
          case "contains": return String(x ?? "").toLowerCase().includes(String(v ?? "").toLowerCase());
        }
      });
    }
    case "sort": {
      const sign = t.order === "descending" ? -1 : 1;
      return rows.slice().sort((a, b) => sign * cmp(a[t.field], b[t.field]));
    }
    case "limit":
      return rows.slice(0, Math.floor(t.n));
    case "bin": {
      const as = t.as ?? `${t.field}_bin`;
      return rows.map((r) => {
        const x = r[t.field];
        return { ...r, [as]: typeof x === "number" ? Math.floor(x / t.step) * t.step : null };
      });
    }
    case "aggregate": {
      const groups = new Map<string, Row[]>();
      for (const r of rows) {
        const key = JSON.stringify(t.groupby.map((g) => r[g]));
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(r);
      }
      const as = t.as ?? (t.op === "count" ? "count" : `${t.op}_${t.field}`);
      return [...groups.values()].map((g) => {
        const out: Row = {};
        for (const k of t.groupby) out[k] = g[0][k];
        const nums = t.field ? g.map((r) => r[t.field!]).filter((x): x is number => typeof x === "number") : [];
        out[as] =
          t.op === "count" ? g.length
          : nums.length === 0 ? null
          : t.op === "sum" ? nums.reduce((a, b) => a + b, 0)
          : t.op === "mean" ? nums.reduce((a, b) => a + b, 0) / nums.length
          : t.op === "median" ? median(nums)
          : t.op === "min" ? Math.min(...nums)
          : Math.max(...nums);
        return out;
      });
    }
  }
}

/** tool_4 execute: dataset_1 + transforms -> transformed_data */
export function executeTransforms(rows: Row[], transforms: DataTransform[]): Row[] {
  return transforms.reduce(applyOne, rows);
}

export function describeTransform(t: DataTransform): string {
  switch (t.type) {
    case "filter": return `filter ${t.field} ${t.op} ${JSON.stringify(t.value)}`;
    case "sort": return `sort by ${t.field} ${t.order ?? "ascending"}`;
    case "limit": return `keep first ${t.n} rows`;
    case "aggregate": return `${t.op}${t.field ? ` of ${t.field}` : ""} by ${t.groupby.join(", ") || "all"}`;
    case "bin": return `bin ${t.field} by ${t.step}`;
  }
}
