import { describe, expect, it } from "vitest";
import { JSDOM } from "jsdom";
import createDOMPurify from "dompurify";
import { decomposeSpec, extractChartContext, extractChartError, extractSummary, makeDataset, validateSpec } from "../shared/tools";
import { checkTransform, executeTransforms, orderTransforms, selectEnabled, updateMapping } from "../shared/transforms";
import { checkCallback, sanitizeWidget } from "../shared/widgetTools";

const ds = makeDataset("t", [
  { month: "2025-01-01", store: "A", units: "10", revenue: 30 },
  { month: "2025-02-01", store: "B", units: "20", revenue: 50 },
  { month: "2025-03-01", store: "A", units: "5", revenue: 15 },
]);

describe("tool_1 extract (data_summary_1)", () => {
  it("infers types and stats", () => {
    const s = extractSummary(ds);
    expect(s.rowCount).toBe(3);
    const by = Object.fromEntries(s.columns.map((c) => [c.name, c]));
    expect(by.units.type).toBe("quantitative");
    expect(by.units.min).toBe(5);
    expect(by.month.type).toBe("temporal");
    expect(by.store.type).toBe("nominal");
    expect(by.store.unique).toBe(2);
  });
});

describe("tool_2 evaluate (chart_validation)", () => {
  const s = extractSummary(ds);
  it("accepts a valid spec", () => {
    const v = validateSpec({ mark: "bar", encoding: { x: { field: "store", type: "nominal" }, y: { field: "units", type: "quantitative", aggregate: "sum" } } }, s);
    expect(v.valid).toBe(true);
  });
  it("rejects unknown fields and produces chart_error", () => {
    const v = validateSpec({ mark: "bar", encoding: { x: { field: "nope", type: "nominal" } } }, s);
    expect(v.valid).toBe(false);
    expect(extractChartError(v)).toContain("nope");
  });
  it("allows fields created by transforms", () => {
    const v = validateSpec({ mark: "bar", transform: [{ calculate: "datum.units*2", as: "double" }], encoding: { y: { field: "double", type: "quantitative" } } }, s);
    expect(v.valid).toBe(true);
  });
  it("rejects specs Vega-Lite cannot compile", () => {
    expect(validateSpec({ encoding: {} }, s).valid).toBe(false);
  });
});

describe("tool_2 extract (chart_context)", () => {
  it("lists mark, encodings and columns", () => {
    const c = extractChartContext({ mark: { type: "line" }, encoding: { x: { field: "month", type: "temporal" } } }, extractSummary(ds));
    expect(c.mark).toBe("line");
    expect(c.fieldsUsed).toEqual(["month"]);
    expect(c.columns).toHaveLength(4);
  });
});

describe("tool_5 decompose (imported_spec)", () => {
  it("splits inline data from the spec", async () => {
    const { dataset, spec } = await decomposeSpec({ mark: "point", data: { values: [{ a: 1 }, { a: 2 }] }, encoding: {} });
    expect(dataset.rows).toHaveLength(2);
    expect(spec.data).toEqual({ name: "table" });
  });
  it("fails without data", async () => {
    await expect(decomposeSpec({ mark: "point" })).rejects.toThrow();
  });
});

describe("transforms (tool_5 compose/modify/select, tool_4 execute)", () => {
  it("executes filter, sort, limit, aggregate", () => {
    const rows = executeTransforms(ds.rows, [
      { type: "filter", field: "units", op: ">=", value: 10 },
      { type: "sort", field: "units", order: "descending" },
      { type: "limit", n: 1 },
    ]);
    expect(rows).toEqual([ds.rows[1]]);
    const agg = executeTransforms(ds.rows, [{ type: "aggregate", groupby: ["store"], op: "sum", field: "units", as: "total" }]);
    expect(agg.find((r) => r.store === "A")!.total).toBe(15);
  });
  it("keeps enabled flags when a widget re-emits and orders by widget", () => {
    let m = updateMapping({}, "w2", [{ type: "limit", n: 2 }]);
    m = updateMapping(m, "w1", [{ type: "filter", field: "store", op: "==", value: "A" }]);
    m = { ...m, w1: [{ ...m.w1[0], enabled: false }] };
    m = updateMapping(m, "w1", [{ type: "filter", field: "store", op: "==", value: "B" }]);
    expect(m.w1[0].enabled).toBe(false);
    const ordered = orderTransforms(m, ["w1", "w2"]);
    expect(ordered.map((o) => o.widgetId)).toEqual(["w1", "w2"]);
    expect(selectEnabled(ordered)).toEqual([{ type: "limit", n: 2 }]);
  });
  it("rejects malformed transforms", () => {
    expect(checkTransform({ type: "filter", field: "x", op: "==", value: 1 }, ds.columns)).toMatch(/unknown field/);
    expect(checkTransform({ type: "drop" }, ds.columns)).toMatch(/unknown transform/);
  });
});

describe("tool_3 modify (widget sanitizing)", () => {
  const purify = createDOMPurify(new JSDOM("").window as any);
  it("strips scripts and handlers", () => {
    const w = sanitizeWidget(
      { title: "t", html: '<label>n <input type="range" name="n" onclick="alert(1)"></label><script>alert(1)</script>', callback: "function (values, spec) { return { spec }; }" },
      purify,
    );
    expect(w.html).not.toMatch(/script|onclick/);
    expect(w.callback.trim()).toBe("return { spec };");
  });
  it("rejects forbidden APIs and syntax errors", () => {
    expect(checkCallback("fetch('x'); return {}").error).toBeTruthy();
    expect(checkCallback("return {").error).toBeTruthy();
  });
});
