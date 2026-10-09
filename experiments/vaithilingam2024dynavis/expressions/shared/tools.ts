// Deterministic tools from design.json: tool_1 extract, tool_2 extract/evaluate, tool_5 decompose.
import { compile } from "vega-lite";
import type {
  Cell,
  ChartContext,
  ChartSpec,
  ColumnSummary,
  ColumnType,
  DataSummary,
  Dataset,
  Row,
  Validation,
} from "./types";

export const DATA_SOURCE = "table";

// ---------------------------------------------------------------- helpers

const DATE_RE = /^\d{4}-\d{2}(-\d{2})?([T ][\d:.]+Z?)?$|^\d{1,2}\/\d{1,2}\/\d{2,4}$/;

function inferType(values: Cell[]): ColumnType {
  const present = values.filter((v) => v !== null && v !== undefined && v !== "");
  if (present.length === 0) return "nominal";
  if (present.every((v) => typeof v === "boolean")) return "boolean";
  if (present.every((v) => typeof v === "number")) return "quantitative";
  if (present.every((v) => typeof v === "string" && DATE_RE.test(v) && !isNaN(Date.parse(v)))) return "temporal";
  return "nominal";
}

/** Coerce numeric-looking strings to numbers and "true"/"false" to booleans. */
export function normalizeRows(rows: Record<string, unknown>[]): Row[] {
  return rows.map((r) => {
    const out: Row = {};
    for (const [k, v] of Object.entries(r)) {
      if (v === undefined || v === null || v === "") out[k] = null;
      else if (typeof v === "number" || typeof v === "boolean") out[k] = v;
      else if (typeof v === "string") {
        const t = v.trim();
        if (t !== "" && /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(t)) out[k] = Number(t);
        else if (t === "true" || t === "false") out[k] = t === "true";
        else out[k] = v;
      } else out[k] = JSON.stringify(v);
    }
    return out;
  });
}

export function makeDataset(name: string, rawRows: Record<string, unknown>[]): Dataset {
  const rows = normalizeRows(rawRows);
  const columns: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!columns.includes(k)) columns.push(k);
  if (rows.length === 0 || columns.length === 0) throw new Error("The dataset has no rows or no columns.");
  return { name, columns, rows };
}

// ---------------------------------------------------------------- tool_1 extract

/** tool_1 extract: dataset_1 -> data_summary_1 */
export function extractSummary(dataset: Dataset): DataSummary {
  const columns: ColumnSummary[] = dataset.columns.map((name) => {
    const values = dataset.rows.map((r) => (r[name] === undefined ? null : r[name]));
    const present = values.filter((v) => v !== null && v !== "");
    const type = inferType(values);
    const uniq = Array.from(new Set(present.map((v) => String(v))));
    const col: ColumnSummary = {
      name,
      type,
      count: present.length,
      missing: values.length - present.length,
      unique: uniq.length,
      samples: [],
    };
    if (type === "quantitative") {
      const nums = present as number[];
      col.min = Math.min(...nums);
      col.max = Math.max(...nums);
      col.mean = Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 1000) / 1000;
      col.samples = nums.slice(0, 5);
    } else if (type === "temporal") {
      const sorted = (present as string[]).slice().sort((a, b) => Date.parse(a) - Date.parse(b));
      col.min = sorted[0];
      col.max = sorted[sorted.length - 1];
      col.samples = sorted.slice(0, 5);
    } else {
      const counts = new Map<string, number>();
      for (const v of present) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
      col.samples = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([k]) => k);
    }
    return col;
  });
  return { datasetName: dataset.name, rowCount: dataset.rows.length, columns, expanded: false };
}

// ---------------------------------------------------------------- tool_5 decompose

/** tool_5 decompose: imported_spec_1 -> dataset_1 + chart_spec_1 */
export async function decomposeSpec(
  imported: unknown,
  fetchUrl: (url: string) => Promise<Record<string, unknown>[]> = defaultFetch,
): Promise<{ dataset: Dataset; spec: ChartSpec }> {
  if (!imported || typeof imported !== "object" || Array.isArray(imported))
    throw new Error("The imported file is not a JSON object.");
  const spec = structuredClone(imported) as ChartSpec;
  const data = spec.data;
  let rows: Record<string, unknown>[];
  if (data && Array.isArray(data.values)) rows = data.values;
  else if (data && typeof data.url === "string") rows = await fetchUrl(data.url);
  else if (Array.isArray(spec.datasets?.[data?.name])) rows = spec.datasets[data.name];
  else throw new Error("The imported spec has no inline data (data.values), data.url, or named dataset.");
  const name = (typeof spec.title === "string" && spec.title) || data?.name || "imported";
  delete spec.datasets;
  spec.data = { name: DATA_SOURCE };
  if (!spec.$schema) spec.$schema = "https://vega.github.io/schema/vega-lite/v5.json";
  return { dataset: makeDataset(String(name), rows), spec };
}

async function defaultFetch(url: string): Promise<Record<string, unknown>[]> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not fetch ${url}`);
  const json = await res.json();
  if (!Array.isArray(json)) throw new Error(`${url} did not return a JSON array of rows.`);
  return json;
}

// ---------------------------------------------------------------- tool_2 evaluate

function collect(node: unknown, key: string, out: unknown[]): void {
  if (Array.isArray(node)) node.forEach((n) => collect(n, key, out));
  else if (node && typeof node === "object") {
    for (const [k, v] of Object.entries(node)) {
      if (k === key) out.push(v);
      collect(v, key, out);
    }
  }
}

function encodingFields(spec: unknown): string[] {
  const fields: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (k === "encoding" && v && typeof v === "object") {
        for (const def of Object.values(v as Record<string, unknown>)) {
          const defs = Array.isArray(def) ? def : [def];
          for (const d of defs) {
            if (d && typeof d === "object" && typeof (d as any).field === "string") fields.push((d as any).field);
          }
        }
      }
      walk(v);
    }
  };
  walk(spec);
  return fields;
}

/** Fields created inside the spec (transform `as`, fold, etc.). */
function derivedFields(spec: unknown): Set<string> {
  const out: unknown[] = [];
  collect(spec, "as", out);
  const names = new Set<string>();
  for (const v of out) {
    if (typeof v === "string") names.add(v);
    else if (Array.isArray(v)) v.forEach((x) => typeof x === "string" && names.add(x));
  }
  for (const n of ["key", "value"]) names.add(n); // fold defaults
  return names;
}

/** tool_2 evaluate: chart_spec -> chart_validation. Compiles with Vega-Lite and checks fields against the data. */
export function validateSpec(spec: unknown, summary: Pick<DataSummary, "columns">, extraFields: string[] = []): Validation {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!spec || typeof spec !== "object" || Array.isArray(spec)) {
    return { valid: false, errors: ["The spec is not a JSON object."], warnings };
  }
  const s = spec as ChartSpec;
  if (s.data && s.data.name !== DATA_SOURCE) {
    if (s.data.values || s.data.url) warnings.push(`The spec carries its own data; it will be replaced by the "${DATA_SOURCE}" dataset.`);
  }
  const known = new Set([...summary.columns.map((c) => c.name), ...derivedFields(s), ...extraFields]);
  for (const f of encodingFields(s)) {
    const base = f.split(/(?<!\\)\./)[0].replace(/\\\./g, ".");
    if (!known.has(f) && !known.has(base)) errors.push(`Field "${f}" is not a column of the dataset (columns: ${summary.columns.map((c) => c.name).join(", ")}).`);
  }
  try {
    const logger: any = {
      _level: 0,
      level(l?: number) { if (l !== undefined) { this._level = l; return this; } return this._level; },
      warn(...m: unknown[]) { warnings.push(m.map(String).join(" ")); return this; },
      info() { return this; },
      debug() { return this; },
      error(...m: unknown[]) { errors.push(m.map(String).join(" ")); return this; },
    };
    compile({ ...s, data: { name: DATA_SOURCE } } as any, { logger });
  } catch (e) {
    errors.push(`Vega-Lite could not compile the spec: ${(e as Error).message}`);
  }
  return { valid: errors.length === 0, errors, warnings };
}

/** Normalize a model-produced spec so it renders from the shared dataset. */
export function normalizeSpec(spec: ChartSpec): ChartSpec {
  const s = structuredClone(spec);
  s.$schema = s.$schema ?? "https://vega.github.io/schema/vega-lite/v5.json";
  s.data = { name: DATA_SOURCE };
  delete s.datasets;
  return s;
}

// ---------------------------------------------------------------- tool_2 extract

/** tool_2 extract: chart_validation_1 -> chart_error_1 (language) */
export function extractChartError(validation: Validation): string {
  if (validation.valid) return "";
  return validation.errors.map((e, i) => `${i + 1}. ${e}`).join("\n");
}

/** tool_2 extract: chart_spec + data_summary -> chart_context_1 */
export function extractChartContext(spec: ChartSpec, summary: DataSummary): ChartContext {
  const unit = spec.layer?.[0] ?? spec.spec ?? spec;
  const markRaw = unit.mark ?? spec.mark;
  const mark = typeof markRaw === "string" ? markRaw : markRaw?.type ?? (spec.layer ? "layer" : "unknown");
  const encodings: ChartContext["encodings"] = [];
  const enc = { ...(spec.encoding ?? {}), ...(unit.encoding ?? {}) };
  for (const [channel, def] of Object.entries(enc as Record<string, any>)) {
    if (def && typeof def === "object" && !Array.isArray(def))
      encodings.push({ channel, field: def.field, type: def.type, aggregate: def.aggregate });
  }
  const params: unknown[] = [];
  collect(spec.params ?? [], "name", params);
  const fieldsUsed = Array.from(new Set(encodingFields(spec)));
  return {
    mark,
    title: typeof spec.title === "string" ? spec.title : spec.title?.text,
    encodings,
    fieldsUsed,
    params: params.filter((p): p is string => typeof p === "string"),
    specTransforms: Array.isArray(spec.transform) ? spec.transform.length : 0,
    columns: summary.columns.map((c) => ({
      name: c.name,
      type: c.type,
      domain:
        c.type === "quantitative" || c.type === "temporal"
          ? ([c.min ?? 0, c.max ?? 0] as [number | string, number | string])
          : c.samples,
    })),
  };
}
