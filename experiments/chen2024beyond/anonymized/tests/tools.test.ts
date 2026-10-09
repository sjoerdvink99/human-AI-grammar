import { describe, expect, it } from "vitest";
import { getDataset } from "../src/server/data";
import { executeSpec } from "../src/server/execute";
import { composeAnalystPrompt, composeIllustrationPrompts, composeResultSentence } from "../src/server/tools";
import { sanitizeSvg } from "../src/server/models";
import { evaluateInsights, rankInsights } from "../src/shared/evaluate";
import { extractJson } from "../src/server/llm";
import type { AnalysisSpec } from "../src/shared/types";

const ds = getDataset("cafe_sales");
const spec: AnalysisSpec = { id: "a1", title: "Rainy cups", rationale: "", filters: [{ column: "weather", op: "=", value: "Rainy" }], groupBy: "drink", agg: "sum", metricColumn: "quantity", sort: "desc", limit: 5 };

describe("P1 tools", () => {
  it("composes r4 from r1+r2+r3 with schema", () => {
    const r4 = composeAnalystPrompt("Why?", { datasetId: "cafe_sales", audience: "owners", tone: "punchy", numCandidates: 4, focusColumns: ["store"] }, ["Ex one."], ds.info);
    expect(r4).toContain("QUESTION: Why?");
    expect(r4).toContain("temperature_c (number)");
    expect(r4).toContain("Ex one.");
  });
  it("executes a spec", () => {
    const r = executeSpec(spec, ds);
    expect(r.error).toBeUndefined();
    expect(r.rows.length).toBeGreaterThan(1);
    expect(r.rows[0].value).toBeGreaterThanOrEqual(r.rows[1].value);
    expect(composeResultSentence(r).text).toContain("Top:");
  });
  it("reports invalid specs instead of throwing", () => {
    const r = executeSpec({ ...spec, metricColumn: "nope" }, ds);
    expect(r.error).toMatch(/unknown metric column/);
  });
  it("evaluates and ranks; keyword affects ranking", () => {
    const items = [{ id: "a", text: "Harbor sells twice as many cups on weekends than on weekdays, 9.1 vs 4.6." }, { id: "b", text: "Rain boosts hot chocolate sales by 80% compared with sunny days." }];
    const s1 = evaluateInsights(items, { weights: { conciseness: 1, readability: 1, specificity: 1, novelty: 1 }, keyword: "rain" });
    expect(rankInsights(items, s1)[0].id).toBe("b");
    for (const s of s1) for (const k of ["conciseness", "readability", "specificity", "novelty"] as const) expect(s[k]).toBeGreaterThanOrEqual(0);
  });
});

describe("P3 tools", () => {
  it("composes one prompt per selection", () => {
    const r15 = composeIllustrationPrompts([{ id: "p1", source: "panel", text: "A rainy street.", caption: "Rain" }]);
    expect(r15).toHaveLength(1);
    expect(r15[0].prompt).toContain("A rainy street.");
  });
  it("sanitizes svg", () => {
    const s = sanitizeSvg('ok <svg onload="x()"><script>alert(1)</script><image href="http://e/x.png"/><use href="#a"/></svg>');
    expect(s).not.toMatch(/script|onload|http:/);
    expect(s).toContain('href="#a"');
    expect(() => sanitizeSvg("nothing")).toThrow();
  });
  it("extracts json from fenced replies", () => {
    expect(extractJson('Here:\n```json\n[{"a":1}]\n```')).toEqual([{ a: 1 }]);
  });
});
