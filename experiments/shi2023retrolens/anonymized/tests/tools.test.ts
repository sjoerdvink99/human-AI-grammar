import { describe, expect, it } from "vitest";
import { analyzeCode, assignComplexity, matchLanguage } from "../src/shared/tools/analyze";
import { collapseSubgraph, proposeGroups, sanitizeFlowchart, selectBest } from "../src/shared/tools/graphEngine";
import { SAMPLE_CODE } from "../src/sample";
import type { Flowchart } from "../src/shared/types";

describe("process 1 tools", () => {
  it("matches languages", () => {
    expect(matchLanguage(SAMPLE_CODE)).toBe("python");
    expect(matchLanguage("const x = 1;\nfunction f(a) { console.log(a); }")).toBe("javascript");
    expect(matchLanguage("package main\nimport \"fmt\"\nfunc main() { x := 1; fmt.Println(x) }")).toBe("go");
    expect(matchLanguage("")).toBe("unknown");
  });
  it("extracts metrics and assigns a tier", () => {
    const a = analyzeCode(SAMPLE_CODE);
    expect(a.metrics.functions).toBe(2);
    expect(a.metrics.loops).toBeGreaterThanOrEqual(3);
    expect(a.metrics.branches).toBeGreaterThanOrEqual(4);
    expect(["simple", "moderate", "complex"]).toContain(a.complexity);
    expect(assignComplexity({ lines: 5, codeLines: 5, functions: 1, branches: 0, loops: 0, maxNesting: 1, cyclomatic: 1 })).toBe("simple");
    expect(assignComplexity({ lines: 400, codeLines: 300, functions: 20, branches: 40, loops: 10, maxNesting: 6, cyclomatic: 51 })).toBe("complex");
  });
});

const fc: Flowchart = {
  title: "t",
  nodes: ["s", "a", "b", "c", "d", "e"].map((id) => ({ id, kind: "process" as const, label: id.toUpperCase(), code: `${id}()` })),
  edges: [
    { source: "s", target: "a" },
    { source: "a", target: "b" },
    { source: "b", target: "c" },
    { source: "c", target: "d" },
    { source: "b", target: "e" },
  ],
};

describe("process 2 tools", () => {
  it("selects the best score", () => expect(selectBest([0.2, 0.9, 0.5])).toBe(1));
  it("sanitizes dangling edges and duplicate ids", () => {
    const { flowchart, warnings } = sanitizeFlowchart({
      title: "",
      nodes: [fc.nodes[0], fc.nodes[0], fc.nodes[1]],
      edges: [{ source: "s", target: "a" }, { source: "a", target: "zz" }],
    });
    expect(flowchart.nodes).toHaveLength(2);
    expect(flowchart.edges).toHaveLength(1);
    expect(warnings).toHaveLength(2);
  });
});

describe("process 5 tools", () => {
  it("extracts, composes, evaluates and ranks", () => {
    const sel = [{ nodeId: "b", code: "b()" }, { nodeId: "d", code: "d()" }];
    const p = proposeGroups(fc, sel, { hops: 1, maxSize: 4, objective: "coverage" });
    expect(p.extracted.length).toBe(2);
    expect(p.ranked.length).toBeGreaterThan(0);
    for (const r of p.ranked) expect(r.nodeIds.length).toBeLessThanOrEqual(4);
    // with coverage objective, top result contains both selected nodes
    expect(p.ranked[0].nodeIds).toEqual(expect.arrayContaining(["b", "d"]));
    for (let i = 1; i < p.scores.length; i++) expect(p.scores[i - 1].score).toBeGreaterThanOrEqual(p.scores[i].score);
  });
  it("collapses a subgraph and rewires edges", () => {
    const out = collapseSubgraph(fc, { id: "x", nodeIds: ["b", "c"], origin: "" }, "Middle");
    expect(out.nodes.map((n) => n.id)).toEqual(["s", "a", "group_1", "d", "e"]);
    expect(out.edges).toEqual(
      expect.arrayContaining([
        { source: "a", target: "group_1" },
        { source: "group_1", target: "d" },
        { source: "group_1", target: "e" },
      ]),
    );
    expect(out.nodes[2].members).toHaveLength(2);
  });
});
