import { describe, expect, it } from "vitest";
import { addChildRule, addRule, deleteRule, emptyRubric, extractPath, flatten, moveRule, updateRule } from "./rubric";
import { executeTest, selectBatch } from "./tools";
import { translateRubric } from "./translate";
import type { Dataset } from "./types";

const ds: Dataset = {
  name: "t",
  columns: ["text"],
  textColumn: "text",
  labels: ["bug", "praise"],
  rows: Array.from({ length: 10 }, (_, i) => ({ id: `row${i + 1}`, fields: { text: `item ${i}` }, gold: i < 3 ? "bug" : undefined })),
};

describe("rubric compose/modify", () => {
  it("adds rules and refinements with version bumps", () => {
    let r = addRule(emptyRubric(), "app crashes on start", "bug");
    expect(r.version).toBe(2);
    const id = r.rules[0].id;
    r = addChildRule(r, id, "user thanks support for fixing a crash", "praise");
    expect(r.rules[0].children).toHaveLength(1);
    r = updateRule(r, id, { criterion: "app crashes" });
    expect(r.rules[0].criterion).toBe("app crashes");
    r = addRule(r, "x", "praise");
    r = moveRule(r, r.rules[1].id, -1);
    expect(r.rules[0].criterion).toBe("x");
    r = deleteRule(r, id);
    expect(flatten(r.rules)).toHaveLength(1);
  });
});

describe("extractPath", () => {
  it("keeps relevant rules with their ancestors", () => {
    let r = addRule(emptyRubric(), "message is a compliment", "praise");
    const pid = r.rules[0].id;
    r = addChildRule(r, pid, "compliment hides a crash report", "bug");
    r = addRule(r, "unrelated thing", "praise");
    const path = extractPath(r, { id: "a", text: "nice app but crash", fields: {} }, { rationale: "", label: "bug", matchedRuleIds: [] });
    expect(path).toHaveLength(1);
    expect(path[0].id).toBe(pid);
    expect(path[0].children[0].label).toBe("bug");
  });
});

describe("dataset tools", () => {
  it("selectBatch skips confirmed rows", () => {
    expect(selectBatch(ds, 2).map((e) => e.id)).toEqual(["row4", "row5"]);
  });
  it("executeTest is deterministic per seed and respects source", () => {
    const a = executeTest(ds, { size: 2, source: "gold", seed: 7 });
    expect(a.every((e) => e.gold === "bug")).toBe(true);
    expect(executeTest(ds, { size: 5, source: "all", seed: 3 })).toEqual(executeTest(ds, { size: 5, source: "all", seed: 3 }));
  });
});

describe("translate", () => {
  it("emits python with the labels and rules", () => {
    const r = addRule(emptyRubric(), 'says "broken"', "bug");
    const py = translateRubric(r.rules, ds.labels, r.version);
    expect(py).toContain('LABELS = ["bug","praise"]');
    expect(py).toContain('\\"broken\\"');
    expect(py).toContain("def classify");
  });
});
