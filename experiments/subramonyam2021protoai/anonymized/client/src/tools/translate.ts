// [tool translate]: (r5 + r7) -> r8*  — one Vega-Lite spec per panel.
import type { Layout, Panel, Table } from "../../../shared/types.ts";
import { columnKind } from "./columns.ts";

export type VegaLiteSpec = Record<string, any>;

export function translatePanel(table: Table, panel: Panel, width = 300, height = 180): VegaLiteSpec | { error: string } {
  const f = panel.fields;
  if (!f.x) return { error: "Select an x field." };
  for (const c of [f.x, f.y, f.color]) if (c && !table.columns.includes(c)) return { error: `Column "${c}" no longer exists.` };
  const kind = (c: string) => columnKind(table, c);
  const values = table.rows.map((r) => {
    const o: Record<string, unknown> = {};
    for (const c of [f.x, f.y, f.color]) if (c) o[c] = kind(c) === "quantitative" && r[c] !== null && r[c] !== "" ? Number(r[c]) : r[c];
    return o;
  });
  const base: VegaLiteSpec = {
    $schema: "https://vega.github.io/schema/vega-lite/v5.json",
    width: "container",
    height,
    autosize: { type: "fit", contains: "padding" },
    data: { values },
    config: { axisX: { labelAngle: 0, labelOverlap: true, labelLimit: 90 }, legend: { orient: "right" } },
  };
  const color = f.color ? { color: { field: f.color, type: kind(f.color) === "quantitative" ? "quantitative" : "nominal" } } : {};
  const xType = kind(f.x);
  // grouped (side-by-side) bars/boxes when a nominal color field is set
  const offset = f.color && kind(f.color) === "nominal" ? { xOffset: { field: f.color } } : {};

  if (f.mark === "histogram") {
    return {
      ...base,
      mark: "bar",
      encoding: {
        x: xType === "quantitative" ? { field: f.x, bin: { maxbins: 20 }, type: "quantitative" } : { field: f.x, type: "nominal", sort: "-y" },
        y: { aggregate: "count", type: "quantitative" },
        ...color,
      },
    };
  }
  if (f.mark === "boxplot") {
    if (!f.y || kind(f.y) !== "quantitative") return { error: "Box plot needs a numeric y field." };
    return { ...base, mark: { type: "boxplot", extent: 1.5 }, encoding: { x: { field: f.x, type: "nominal" }, y: { field: f.y, type: "quantitative" }, ...color, ...offset } };
  }
  if (f.mark === "point") {
    if (!f.y) return { error: "Scatter needs a y field." };
    return {
      ...base,
      mark: { type: "point", filled: true, opacity: 0.7 },
      encoding: { x: { field: f.x, type: xType }, y: { field: f.y, type: kind(f.y) }, ...color, tooltip: [f.x, f.y, f.color].filter(Boolean).map((c) => ({ field: c })) },
    };
  }
  // bar / line with aggregation
  const agg = f.aggregate;
  let y: Record<string, unknown>;
  if (agg === "count" || !f.y) y = { aggregate: "count", type: "quantitative", title: "count" };
  else if (agg === "none") y = { field: f.y, type: "quantitative" };
  else {
    if (kind(f.y) !== "quantitative") return { error: `"${agg}" needs a numeric y field.` };
    y = { field: f.y, aggregate: agg, type: "quantitative" };
  }
  return {
    ...base,
    mark: f.mark === "line" ? { type: "line", point: true } : "bar",
    encoding: {
      x: { field: f.x, type: f.mark === "line" && xType === "quantitative" ? "quantitative" : "nominal", sort: f.mark === "bar" ? "-y" : undefined },
      y,
      ...color,
      ...(f.mark === "bar" ? offset : {}),
      tooltip: [{ field: f.x }, y],
    },
  };
}

/** Translate the whole layout: r8* in panel order. */
export function translateLayout(table: Table, layout: Layout) {
  return layout.panels.map((p) => ({ panelId: p.id, spec: translatePanel(table, p, 300, p.h * 220 - 80 + (p.h - 1) * 10) }));
}
