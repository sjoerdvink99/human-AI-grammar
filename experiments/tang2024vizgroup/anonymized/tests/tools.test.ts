import { describe, expect, it } from "vitest";
import { evaluateThresholds_tool3, extractMetricTable_tool3 } from "../shared/metrics";
import { applySlice, composeCandidateSlices_tool3 } from "../shared/slices";
import type { ResultRow, SavedMetric, SavedSlice } from "../shared/types";
import { extractJson } from "../server/llm";
import { composeResultsTable_tool3 } from "../server/process1";
import { assignClusters_tool2, matchTopicLabels_tool3 } from "../server/process2";
import { composeGroups_tool3, selectProblemGroups_tool3 } from "../server/process5";
import { executeSlice_tool3 } from "../server/process6";
import { executeMetric_tool3 } from "../server/process7";

const row = (id: string, configName: string, verdict: ResultRow["verdict"], topic: string, latencyMs = 100, outputLength = 50): ResultRow => ({
  id, configId: configName, configName, exampleId: id.split("__")[1] ?? id, input: "q", output: "a", verdict, rationale: "r", latencyMs, outputLength, topic,
});
const table: ResultRow[] = [
  row("a__1", "A", "pass", "Math"), row("a__2", "A", "fail", "Math", 300, 200), row("a__3", "A", "pass", "Facts"),
  row("b__1", "B", "pass", "Math"), row("b__2", "B", "pass", "Math"), row("b__3", "B", "partial", "Facts", 500, 400),
];

describe("process 1 tool_3 compose", () => {
  it("joins outputs, verdicts and rationales", () => {
    const t = composeResultsTable_tool3({
      configs: [{ id: "c", name: "C", template: "{{input}}", model: "haiku" }],
      examples: [{ id: "e", input: "hi" }],
      outputs: [{ id: "c__e", configId: "c", exampleId: "e", output: "yo", latencyMs: 5, outputLength: 2 }],
      verdicts: { c__e: "pass" }, rationales: { c__e: "fine" }, topics: null,
    });
    expect(t[0]).toMatchObject({ configName: "C", input: "hi", verdict: "pass", rationale: "fine" });
  });
});

describe("process 2 tools", () => {
  it("k-means separates two obvious clusters deterministically", () => {
    const v = { a: [0, 0], b: [0.1, 0], c: [1, 1], d: [0.9, 1] };
    const c1 = assignClusters_tool2(v, 2);
    expect(c1.a).toBe(c1.b);
    expect(c1.c).toBe(c1.d);
    expect(c1.a).not.toBe(c1.c);
    expect(assignClusters_tool2(v, 2)).toEqual(c1);
  });
  it("matches cluster names to items", () => {
    expect(matchTopicLabels_tool3({ x: 0, y: 1 }, [{ cluster: 0, name: "Zero", description: "" }, { cluster: 1, name: "One", description: "" }])).toEqual({ x: "Zero", y: "One" });
  });
});

describe("process 4 compose candidate slices", () => {
  it("from a legend group", () => {
    const c = composeCandidateSlices_tool3({ kind: "group", groupField: "topic", groupValue: "Math" }, table);
    expect(c.length).toBe(4);
    expect(applySlice(table, c[0].filters).length).toBe(4);
    expect(applySlice(table, c[1].filters).map((r) => r.id)).toEqual(["a__2"]);
  });
  it("from a brush", () => {
    const c = composeCandidateSlices_tool3({ kind: "brush", groupField: "verdict", xField: "outputLength", yField: "latencyMs", xRange: [150, 450], yRange: [200, 600], rowIds: ["a__2", "b__3"] }, table);
    expect(applySlice(table, c[0].filters).map((r) => r.id)).toEqual(["a__2", "b__3"]);
  });
});

describe("process 5 tools", () => {
  it("groups by topic × config and selects confirmed severe groups", () => {
    const g = composeGroups_tool3([{ id: "1", input: "" }, { id: "2", input: "" }, { id: "3", input: "" }], table.map((r) => ({ id: r.id, configId: "", exampleId: "", output: "", latencyMs: 0, outputLength: 0 })), table, null);
    expect(g.length).toBe(4);
    const sel = selectProblemGroups_tool3(
      [{ groupId: "grp_1", score: 2, issues: ["x"] }, { groupId: "grp_2", score: 4, issues: [] }],
      [{ groupId: "grp_1", confirmed: true, severity: 4, reason: "" }, { groupId: "grp_2", confirmed: false, severity: 1, reason: "" }],
    );
    expect(sel).toEqual(["grp_1"]);
  });
});

describe("processes 6–9", () => {
  it("executes slices and metrics with validation, extracts and evaluates", () => {
    expect(() => executeSlice_tool3({ id: "x", name: "", filters: [], source: "chart" }, table, [])).toThrow();
    const slices = executeSlice_tool3({ id: "x", name: "Math", filters: [{ field: "topic", op: "eq", value: "Math" }], source: "chart" }, table, []) as SavedSlice[];
    expect(slices[0].rowIds.length).toBe(4);
    expect(() => executeMetric_tool3({ id: "", name: "bad", field: "verdict", aggregate: "rate", target: "nope", threshold: 0.5, direction: "gte" }, [])).toThrow();
    const metrics = executeMetric_tool3({ id: "", name: "pass rate", field: "verdict", aggregate: "rate", target: "pass", threshold: 0.8, direction: "gte" }, []) as SavedMetric[];
    const t = extractMetricTable_tool3(slices, metrics, table, []);
    expect(t.find((r) => r.configName === "A")!.value).toBe(0.5);
    expect(t.find((r) => r.configName === "B")!.value).toBe(1);
    const f = evaluateThresholds_tool3(slices, metrics, table, []);
    expect(f.map((x) => x.configName)).toEqual(["A"]);
  });
});

describe("llm json extraction", () => {
  it("handles fences and prose", () => {
    expect(extractJson('Sure!\n```json\n[{"a":1}]\n```')).toEqual([{ a: 1 }]);
    expect(extractJson('here {"x": [1,2]} ok')).toEqual({ x: [1, 2] });
  });
});
