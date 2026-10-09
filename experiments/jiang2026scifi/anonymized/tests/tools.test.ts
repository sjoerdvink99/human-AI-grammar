import { describe, expect, it } from "vitest";
import { extractConceptSpec, matchDataEvidence, matchNodeContext } from "../src/shared/tools";
import { executeCandidate } from "../server/execute";
import { extractJson } from "../server/llm";
import type { ConceptMap, Dataset } from "../src/shared/types";

const map: ConceptMap = {
  rootId: "r",
  nodes: {
    r: { id: "r", label: "Attrition", description: "", columns: [], parentId: null, childIds: ["a", "b"], origin: "seed" },
    a: { id: "a", label: "Workload", description: "hours worked", columns: ["weekly_hours"], parentId: "r", childIds: [], origin: "human" },
    b: { id: "b", label: "Manager support", description: "", columns: [], parentId: "r", childIds: [], origin: "human" },
  },
};
const ds: Dataset = {
  name: "t.csv",
  columns: ["weekly_hours", "manager_support", "department"],
  rows: [["40", "3", "Sales"], ["55", "1", "Support"], ["", "5", "Sales"]],
};

describe("tools", () => {
  it("matchNodeContext returns path and neighbours (r5)", () => {
    const c = matchNodeContext(map, "a");
    expect(c.path).toEqual(["Attrition", "Workload"]);
    expect(c.siblings).toEqual(["Manager support"]);
  });
  it("matchDataEvidence ranks linked and name-matched columns (r6)", () => {
    expect(matchDataEvidence(matchNodeContext(map, "a"), ds).matchedColumns[0].name).toBe("weekly_hours");
    expect(matchDataEvidence(matchNodeContext(map, "b"), ds).matchedColumns[0].name).toBe("manager_support");
  });
  it("extractConceptSpec collects descendant columns (r15)", () => {
    const s = extractConceptSpec(map, "r", ds);
    expect(s.columns.map((c) => c.name)).toEqual(["weekly_hours"]);
    expect(s.childConcepts).toHaveLength(2);
  });
  it("executeCandidate runs code per row and reports errors", () => {
    const ok = executeCandidate("return row.weekly_hours === '' ? null : row.weekly_hours / 40;", ds, "number");
    expect(ok.ok).toBe(true);
    expect(ok.values[0]).toBe(1);
    const bad = executeCandidate("return row.x.y;", ds, "number");
    expect(bad.ok).toBe(false);
    const syntax = executeCandidate("return (", ds, "number");
    expect(syntax.error).toMatch(/Syntax/);
    const loop = executeCandidate("while(true){}", ds, "number");
    expect(loop.ok).toBe(false);
  });
  it("extractJson handles fences and prose", () => {
    expect(extractJson('Here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(extractJson('x {"terms":["a"]} y')).toEqual({ terms: ["a"] });
  });
});
