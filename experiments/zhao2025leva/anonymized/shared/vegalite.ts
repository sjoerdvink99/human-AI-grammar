// Compiles a ChartSpec to Vega-Lite. Rendering it is the job of tool_1 (dashboard, highlights, story)
// and tool_3 (rendering a suggestion with the chart type the human picked).
import type { ChartSpec, DataProfile, Highlight, Mark } from "./types";
import { colType } from "./tools";

export const ACCENT = "#3b6fd8";
export const MUTED = "#d5d9e0";
export const HIGHLIGHT = "#e8733a";

export type RenderMode =
  | { kind: "dashboard" } // r7: data named "table" with a __sel column, plus a brush/click param named "sel"
  | { kind: "standalone"; highlight?: Highlight | null };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type VL = Record<string, any>;

function toDateTime(v: number | string): VL {
  const d = new Date(typeof v === "number" ? v : Date.parse(v));
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, date: d.getUTCDate(), utc: true };
}

export function toVegaLite(spec: ChartSpec, profile: DataProfile, mode: RenderMode, markOverride?: Mark): VL {
  const mark: Mark = markOverride ?? spec.mark;
  const xt = colType(profile, spec.x) ?? "nominal";
  const binned = xt === "quantitative" && (mark === "bar" || mark === "area" || mark === "line");
  const x: VL = { field: spec.x, type: xt, title: spec.x };
  if (binned) x.bin = { maxbins: 12 };
  if (xt === "temporal") x.timeUnit = "utcyearmonth";
  if (xt === "nominal") x.axis = { labelAngle: -30, labelLimit: 90 };
  if (xt === "nominal" && mark === "bar") x.sort = "-y";

  const y: VL =
    spec.aggregate === "count" || !spec.y
      ? { aggregate: "count", type: "quantitative", title: "Count" }
      : spec.aggregate === "none"
        ? { field: spec.y, type: "quantitative" }
        : { field: spec.y, aggregate: spec.aggregate, type: "quantitative", title: `${spec.aggregate} of ${spec.y}` };

  const base: VL = {
    $schema: "https://vega.github.io/schema/vega-lite/v6.json",
    width: "container",
    height: 160,
    autosize: { type: "fit-x", contains: "padding" },
    config: { view: { stroke: null }, axis: { labelFontSize: 10, titleFontSize: 11 } },
  };

  // arc: x is the category, y the angle
  if (mark === "arc") {
    const enc: VL = { theta: { ...y, stack: true }, color: { field: spec.x, type: "nominal" } };
    if (mode.kind === "dashboard") {
      return { ...base, data: { name: "table" }, transform: [{ filter: "datum.__sel" }], params: [{ name: "sel", select: { type: "point", fields: [spec.x], on: "click", clear: "dblclick" } }], mark: { type: "arc", tooltip: true }, encoding: enc };
    }
    const h = withHighlight(enc, spec, xt, mode.highlight, "arc");
    return { ...base, mark: { type: "arc", tooltip: true }, encoding: h.encoding, ...(h.params ? { params: h.params } : {}) };
  }

  const markDef: VL = { type: mark, tooltip: true };
  if (mark === "line") markDef.point = true;
  const enc: VL = { x, y };
  if (mode.kind === "dashboard") {
    const { title: _t, axis: _a, sort: _s, ...xTip } = x; // eslint-disable-line @typescript-eslint/no-unused-vars
    markDef.tooltip = undefined;
    enc.tooltip = [xTip, y];
  }

  if (mode.kind === "dashboard") {
    // Cross-filter (tool_1): every row carries __sel; the selected part is drawn in the accent colour.
    enc.color = { field: "__sel", type: "nominal", scale: { domain: [true, false], range: [ACCENT, MUTED] }, legend: null };
    enc.order = { field: "__sel", type: "nominal", sort: "descending" };
    const select = xt === "nominal"
      ? { type: "point", fields: [spec.x], on: "click", clear: "dblclick" }
      : { type: "interval", encodings: ["x"] };
    return { ...base, data: { name: "table" }, params: [{ name: "sel", select }], mark: markDef, encoding: enc };
  }

  if (spec.color && colType(profile, spec.color)) enc.color = { field: spec.color, type: colType(profile, spec.color) };
  const h = withHighlight(enc, spec, xt, mode.highlight, mark);
  return { ...base, mark: markDef, encoding: h.encoding, ...(h.params ? { params: h.params } : {}) };
}

function withHighlight(enc: VL, spec: ChartSpec, xt: string, hl: Highlight | null | undefined, mark: string): { encoding: VL; params?: VL[] } {
  if (!hl) return { encoding: enc };
  // The highlight is a pre-filled selection param, so Vega handles bins and time units itself.
  const param: VL | null = hl.values?.length && xt === "nominal"
    ? { name: "hl", select: { type: "point", fields: [spec.x] }, value: hl.values.map((v) => ({ [spec.x]: v })) }
    : hl.range
      ? { name: "hl", select: { type: "interval", encodings: ["x"] }, value: { x: xt === "temporal" ? hl.range.map(toDateTime) : hl.range.map(Number) } }
      : null;
  if (!param) return { encoding: enc };
  const out: VL = { ...enc, opacity: { condition: { param: "hl", empty: false, value: 1 }, value: 0.3 } };
  if (!enc.color && mark !== "arc") out.color = { condition: { param: "hl", empty: false, value: HIGHLIGHT }, value: ACCENT };
  return { encoding: out, params: [param] };
}
