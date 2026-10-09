import { describe, expect, it } from "vitest";
import { SAMPLES } from "../data/samples";
import { toDataset } from "../data/load";
import { defaultSpec, executeChart, executePatternQuery } from "./execute";
import { computeLayout } from "./layout";
import { translateBrush, translateSketch } from "./translate";
import { validateRecommendation } from "./validate";

const sales = SAMPLES.find((s) => s.id === "sales")!.load();

describe("process 1 tools", () => {
  it("renders an overview (r1 → r2)", () => {
    const v = executeChart(defaultSpec(sales), sales);
    expect(v.spec.x).toBe("week");
    expect(v.spec.color).toBe("product");
    expect(v.data.series).toHaveLength(12);
  });

  it("translates a rising sketch and finds rising products (r3 → r4 → r5)", () => {
    const r2 = executeChart(defaultSpec(sales), sales);
    const l = computeLayout(r2, 600, 360);
    const pi = l.plotInner;
    const sketch = Array.from({ length: 30 }, (_, i) => ({ px: pi.x + (pi.w * i) / 29, py: pi.y + pi.h - (pi.h * i) / 29 }));
    const q = translateSketch(sketch, r2, l);
    expect(q.shape).toHaveLength(32);
    expect(q.shape[0]).toBeLessThan(q.shape[31]);
    const { matches, visual } = executePatternQuery(q, sales);
    expect(["Trail Shoe", "Earbuds"]).toContain(matches[0].key);
    expect(visual.data.series).toHaveLength(3);
    expect(visual.overlay).toHaveLength(32);
  });
});

describe("process 2 validation", () => {
  it("drops specs with unknown fields and duplicates", () => {
    const { rec, errors } = validateRecommendation(
      {
        main: { mark: "line", x: "week", y: "units", color: "category", aggregate: "sum" },
        alternatives: [
          { mark: "bar", x: "category", y: "revenue", aggregate: "sum" },
          { mark: "bar", x: "nonexistent", y: "revenue" },
          { mark: "line", x: "week", y: "units", color: "category", aggregate: "sum" },
          { mark: "point", x: "price", y: "product" },
        ],
      },
      sales,
    );
    expect(rec.main?.x).toBe("week");
    expect(rec.alternatives).toHaveLength(1);
    expect(errors.length).toBe(2);
  });
});

describe("process 3 tools", () => {
  it("translates a brush on a bar chart into a category filter (r13 → r14 → r15)", () => {
    const r12 = executeChart({ id: "s", title: "t", mark: "bar", x: "product", y: "units", color: null, aggregate: "sum" }, sales);
    const l = computeLayout(r12, 600, 360);
    const pi = l.plotInner;
    const fq = translateBrush({ x0: pi.x, y0: pi.y, x1: pi.x + pi.w / 3, y1: pi.y + pi.h }, r12, l);
    const f = fq.filters[0];
    expect("in" in f && f.in.length).toBeGreaterThan(1);
    const r15 = executeChart({ ...r12.spec, filters: fq.filters }, sales);
    expect(r15.data.series[0].points.length).toBe("in" in f ? f.in.length : -1);
  });
});

describe("loading", () => {
  it("infers field types from CSV-like rows", () => {
    const ds = toDataset("t", [
      { d: "2024-01-01", g: "a", v: "3" },
      { d: "2024-02-01", g: "b", v: 4 },
    ]);
    expect(ds.fields.map((f) => f.type)).toEqual(["date", "string", "number"]);
  });
});
