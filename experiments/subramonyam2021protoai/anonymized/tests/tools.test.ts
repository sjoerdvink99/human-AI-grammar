import { describe, it, expect } from "vitest";
import { executeOperation, compileExpression } from "../client/src/tools/execute.ts";
import { translatePanel } from "../client/src/tools/translate.ts";
import { assignPanelLabels } from "../client/src/tools/assign.ts";
import { movePanel, findSlot } from "../client/src/components/layoutUtils.ts";
import { emptyOperation } from "../client/src/state.ts";
import type { Panel, Table } from "../shared/types.ts";

const t: Table = {
  columns: ["cat", "score", "text"],
  rows: [
    { cat: "a", score: 1, text: "hi" },
    { cat: "b", score: 5, text: "hello" },
    { cat: "a", score: 3, text: null },
  ],
};
const panel = (fields: Partial<Panel["fields"]>): Panel => ({
  id: "p", title: "", col: 0, row: 0, w: 2, h: 1,
  fields: { mark: "bar", x: "cat", y: "score", color: null, aggregate: "mean", ...fields },
});

describe("tool execute (r5_1 + r11 -> r5_2)", () => {
  it("filters numerically", () => {
    expect(executeOperation(t, { ...emptyOperation, op: "filter", column: "score", operator: ">=", value: "3" }).rows).toHaveLength(2);
  });
  it("sorts desc with nulls last", () => {
    const r = executeOperation(t, { ...emptyOperation, op: "sort", column: "score", direction: "desc" });
    expect(r.rows.map((x) => x.score)).toEqual([5, 3, 1]);
  });
  it("derives with len() and arithmetic", () => {
    const r = executeOperation(t, { ...emptyOperation, op: "derive", newColumn: "x", expression: "score * 2 + len(text)" });
    expect(r.rows.map((x) => x.x)).toEqual([4, 15, 6]);
  });
  it("rejects unknown columns", () => {
    expect(() => compileExpression("nope + 1", t.columns)).toThrow();
  });
  it("does not mutate the input", () => {
    executeOperation(t, { ...emptyOperation, op: "drop", column: "text" });
    expect(t.columns).toContain("text");
  });
});

describe("tool translate (r5 + r7 -> r8)", () => {
  it("produces a vega-lite bar spec with mean aggregate", () => {
    const s: any = translatePanel(t, panel({}));
    expect(s.mark).toBe("bar");
    expect(s.encoding.y.aggregate).toBe("mean");
  });
  it("reports errors for invalid selections", () => {
    expect(translatePanel(t, panel({ mark: "boxplot", y: "text" }))).toHaveProperty("error");
  });
});

describe("tool assign (-> r9)", () => {
  it("labels highest and lowest groups", () => {
    const l = assignPanelLabels(t, panel({}));
    expect(l.find((x) => x.label === "highest")?.value).toBe("b (5)");
    expect(l.find((x) => x.label === "lowest")?.value).toBe("a (2)");
  });
});

describe("compose layout (r7)", () => {
  it("pushes overlapping panels down", () => {
    const layout = { columns: 4, panels: [panel({}), { ...panel({}), id: "q", col: 2 }] };
    const moved = movePanel(layout, "q", 1, 0);
    const p = moved.panels.find((x) => x.id === "p")!;
    expect(p.row).toBe(1);
    expect(findSlot(moved, 2, 1)).toEqual({ col: 2, row: 1 });
  });
});
