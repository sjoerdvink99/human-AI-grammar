import { describe, expect, it } from "vitest";
import { compile } from "vega-lite";
import { coffeeOrders } from "../shared/sample";
import {
  aggregateForChart, extractViews, initialDashboard, profileData, rowInSelection, runAnalyses, summarizeSelection, validateChartSpec,
} from "../shared/tools";
import { toVegaLite } from "../shared/vegalite";
import { extractJson } from "../server/model";
import { sanitizeHtml } from "../server/processes";
import type { DataSelection } from "../shared/types";

const rows = coffeeOrders();
const r1 = profileData("coffee", rows);

describe("tools", () => {
  it("profiles column types (r1)", () => {
    const t = Object.fromEntries(r1.columns.map((c) => [c.name, c.type]));
    expect(t.date).toBe("temporal");
    expect(t.store).toBe("nominal");
    expect(t.price).toBe("quantitative");
  });

  it("builds an initial dashboard (r8) whose views compile", () => {
    const r8 = initialDashboard(r1);
    expect(r8.views.length).toBeGreaterThanOrEqual(4);
    for (const v of r8.views) {
      expect(() => compile(toVegaLite(v.spec, r1, { kind: "dashboard" }) as never)).not.toThrow();
      expect(() => compile(toVegaLite(v.spec, r1, { kind: "standalone" }) as never)).not.toThrow();
    }
  });

  it("compiles highlight specs (r21)", () => {
    const r8 = initialDashboard(r1);
    const nominal = r8.views.find((v) => v.spec.x === "store")!;
    const temporal = r8.views.find((v) => v.spec.x === "date")!;
    expect(() => compile(toVegaLite(nominal.spec, r1, { kind: "standalone", highlight: { viewId: nominal.id, values: ["Airport"], range: null } }) as never)).not.toThrow();
    expect(() => compile(toVegaLite(temporal.spec, r1, { kind: "standalone", highlight: { viewId: temporal.id, values: null, range: ["2025-06-01", "2025-08-31"] } }) as never)).not.toThrow();
  });

  it("rejects chart specs with unknown columns", () => {
    expect(validateChartSpec({ title: "t", rationale: "", mark: "bar", x: "nope", y: null, aggregate: "count", color: null }, r1)).toBeNull();
    const fixed = validateChartSpec({ title: "t", rationale: "", mark: "bar", x: "store", y: "store", aggregate: "mean", color: null }, r1)!;
    expect(fixed.y).toBeNull();
    expect(fixed.aggregate).toBe("count");
  });

  it("summarizes a selection (r10) and runs analyses (r12)", () => {
    const sel: DataSelection = { viewId: "v2", field: "store", kind: "point", values: ["Airport"] };
    const r10 = summarizeSelection(rows, r1, sel);
    expect(r10.count).toBe(rows.filter((r) => r.store === "Airport").length);
    const r12 = runAnalyses(rows, r1, sel, [
      { kind: "compare_mean", column: "wait_minutes", column2: null, why: "" },
      { kind: "compare_distribution", column: "product", column2: null, why: "" },
      { kind: "correlation", column: "wait_minutes", column2: "rating", why: "" },
      { kind: "compare_mean", column: "store", column2: null, why: "" }, // wrong type, skipped
    ]);
    expect(r12).toHaveLength(3);
    expect(Number(r12[0].stats.meanIn)).toBeGreaterThan(Number(r12[0].stats.meanOut));
  });

  it("filters temporal intervals", () => {
    const sel: DataSelection = { viewId: "v1", field: "date", kind: "interval", range: [Date.parse("2025-07-01"), Date.parse("2025-07-31")] };
    expect(rowInSelection({ date: "2025-07-10" }, sel, r1)).toBe(true);
    expect(rowInSelection({ date: "2025-08-10" }, sel, r1)).toBe(false);
  });

  it("extracts views with aggregated data (r24)", () => {
    const r8 = initialDashboard(r1);
    const r24 = extractViews(r8, [r8.views[1].id], rows, r1);
    expect(r24.views).toHaveLength(1);
    expect(r24.views[0].data.length).toBeGreaterThan(0);
    expect(aggregateForChart(rows, r8.views[0].spec, r1).length).toBe(12);
  });
});

describe("model I/O", () => {
  it("extracts JSON from fenced replies", () => {
    expect(extractJson('```json\n[{"a":1}]\n```')).toEqual([{ a: 1 }]);
    expect(extractJson('Here you go: {"a": 2} thanks')).toEqual({ a: 2 });
  });
  it("sanitizes generated HTML (r27)", () => {
    const out = sanitizeHtml('<p onclick="x()">hi</p><script>alert(1)</script><a href="javascript:alert(1)">x</a>');
    expect(out).not.toMatch(/script|onclick|javascript:/i);
  });
});
