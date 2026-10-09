import { describe, expect, it } from "vitest";
import {
  composeDraft,
  draftToText,
  extractBlock,
  matchNodeToBlock,
  matchSpanToNode,
  orphanBlocks,
  replaceSpan,
  staleNodes,
} from "./draft.ts";
import { addChildren, addGoalNode, composeOutline, deleteNode, descendants, flatten, moveNode, updateNodeText } from "./outline.ts";

const outline = () =>
  composeOutline("Cities should ban cars from their centres.", [
    { aspect: "Safety", points: ["Fewer collisions", "Cleaner air"] },
    { aspect: "Economy", points: ["Footfall rises"] },
  ]);

const gen = (o: ReturnType<typeof outline>) =>
  flatten(o)
    .filter((f) => f.node.kind !== "aspect")
    .map((f) => ({ nodeId: f.node.id, text: `Block for ${f.node.text}` }));

describe("outline tools", () => {
  it("composes thesis -> aspects -> points (P1)", () => {
    const o = outline();
    expect(o.kind).toBe("thesis");
    expect(o.children.map((c) => c.text)).toEqual(["Safety", "Economy"]);
    expect(o.children[0].children.map((c) => c.kind)).toEqual(["point", "point"]);
  });
  it("adds a goal node (P2) and children (P7/P9)", () => {
    let o = addGoalNode(outline(), "Persuade the council");
    expect(o.children.at(-1)!.kind).toBe("goal");
    const { outline: o2, ids } = addChildren(o, o.children[0].children[0].id, "counterargument", ["Drivers lose access"]);
    o = o2;
    expect(ids).toHaveLength(1);
    expect(o.children[0].children[0].children[0].kind).toBe("counterargument");
  });
  it("extracts dependents (P10)", () => {
    const o = outline();
    expect(descendants(o, o.children[0].id).map((n) => n.text)).toEqual(["Fewer collisions", "Cleaner air"]);
  });
  it("moves and deletes nodes but never the root", () => {
    const o = outline();
    const moved = moveNode(o, o.children[1].id, -1);
    expect(moved.children[0].text).toBe("Economy");
    expect(deleteNode(o, o.id)).toBe(o);
    expect(deleteNode(o, o.children[0].id).children).toHaveLength(1);
  });
});

describe("draft tools", () => {
  it("composes blocks in outline order with deterministic headings (P4)", () => {
    const o = outline();
    const d = composeDraft(o, null, gen(o));
    expect(d.blocks.map((b) => b.kind)).toEqual(["intro", "heading", "paragraph", "paragraph", "heading", "paragraph"]);
    expect(d.blocks[1].text).toBe("Safety");
    expect(draftToText(d)).toContain("## Safety");
  });
  it("detects stale nodes and orphan blocks (P5)", () => {
    const o = outline();
    const d = composeDraft(o, null, gen(o));
    expect(staleNodes(o, d)).toHaveLength(0);
    const o2 = updateNodeText(o, o.children[0].children[0].id, "Far fewer collisions");
    expect(staleNodes(o2, d).map((n) => n.text)).toEqual(["Far fewer collisions"]);
    const o3 = deleteNode(o, o.children[1].id);
    expect(orphanBlocks(o3, d)).toHaveLength(2);
    const d3 = composeDraft(o3, d, []);
    expect(d3.blocks).toHaveLength(4);
  });
  it("inserts new child blocks after their parent (P7)", () => {
    const o = outline();
    const d = composeDraft(o, null, gen(o));
    const parent = o.children[0].children[0];
    const { outline: o2, ids } = addChildren(o, parent.id, "counterargument", ["But drivers"]);
    const d2 = composeDraft(o2, d, [{ nodeId: ids[0], text: "Counter block" }]);
    const i = d2.blocks.findIndex((b) => b.nodeId === parent.id);
    expect(d2.blocks[i + 1].text).toBe("Counter block");
    expect(d2.blocks[0]).toBe(d.blocks[0]);
  });
  it("replaces spans and matches both ways (P8, P12, P15, P16)", () => {
    const o = outline();
    const d = composeDraft(o, null, gen(o));
    const b = d.blocks[2];
    const span = { blockId: b.id, start: 6, end: 9, text: "for" };
    const d2 = replaceSpan(d, span, "about")!;
    expect(d2.blocks[2].text).toBe("Block about Fewer collisions");
    // offsets shifted: falls back to search
    expect(replaceSpan(d2, { ...span, text: "about", start: 0, end: 5 }, "on")!.blocks[2].text).toBe("Block on Fewer collisions");
    expect(replaceSpan(d2, span, "x")).toBeNull();
    expect(matchSpanToNode(d, span)).toBe(b.nodeId);
    expect(matchNodeToBlock(d, b.nodeId)).toBe(b.id);
    expect(extractBlock(d, span)).toBe(b);
  });
});
