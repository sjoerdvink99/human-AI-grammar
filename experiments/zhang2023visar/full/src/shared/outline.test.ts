import { describe, expect, it } from "vitest";
import { addNode, attachRecommendations, composeFromRecommendations, descendants, emptyOutline, moveSibling, orderedIds, removeNode, reparent, updateNodeText } from "./outline";
import { assemble, emptyDraft, matchBlock, matchNode, mergeBlocks, replaceBlock, staleIds } from "./draft";
import { layoutOutline } from "./layout";

function sample() {
  return composeFromRecommendations(emptyOutline(), "Cities should ban cars", ["Health", "Climate"], [
    { aspect: "Health", point: "Fewer crashes" },
    { aspect: "Health", point: "Cleaner air" },
    { aspect: "Climate", point: "Lower emissions" },
  ]);
}

describe("outline (tool compose / extract / modify)", () => {
  it("composes argument -> aspects -> points", () => {
    const { outline } = sample();
    const ids = orderedIds(outline);
    expect(ids.map((i) => outline.nodes[i].text)).toEqual(["Cities should ban cars", "Health", "Fewer crashes", "Cleaner air", "Climate", "Lower emissions"]);
    expect(outline.nodes[ids[0]].kind).toBe("claim");
    expect(outline.nodes[ids[1]].kind).toBe("aspect");
    expect(outline.nodes[ids[2]].kind).toBe("point");
  });

  it("attaches elaborations under an existing node", () => {
    const { outline, newIds } = sample();
    const r = attachRecommendations(outline, newIds[2], ["Pedestrians"], [{ aspect: "Pedestrians", point: "Kids walk to school" }]);
    expect(descendants(r.outline, newIds[2]).map((d) => d.text)).toEqual(["Pedestrians", "Kids walk to school"]);
  });

  it("extracts descendants with depth", () => {
    const { outline, newIds } = sample();
    const d = descendants(outline, newIds[0]);
    expect(d).toHaveLength(5);
    expect(d[1].depth).toBe(2);
  });

  it("reparents but refuses cycles", () => {
    const { outline, newIds } = sample();
    const [root, health] = newIds;
    expect(reparent(outline, root, health)).toBe(outline);
    const g = addNode(outline, "My goal", "goal", null);
    const moved = reparent(g.outline, g.id, health);
    expect(moved.nodes[g.id].parentId).toBe(health);
    expect(moved.roots).not.toContain(g.id);
  });

  it("removes subtrees and reorders siblings", () => {
    const { outline, newIds } = sample();
    const health = newIds[1];
    const r = removeNode(outline, health);
    expect(Object.keys(r.nodes)).toHaveLength(3);
    const m = moveSibling(outline, health, 1);
    expect(m.nodes[newIds[0]].children[1]).toBe(health);
  });

  it("lays out a tree left to right", () => {
    const { outline, newIds } = sample();
    const { placed } = layoutOutline(outline);
    expect(placed[newIds[0]].x).toBe(0);
    expect(placed[newIds[1]].x).toBeGreaterThan(0);
  });
});

describe("draft (tool compose / modify / match)", () => {
  it("merges, detects stale blocks and assembles in outline order", () => {
    const { outline, newIds } = sample();
    let d = mergeBlocks(emptyDraft(), outline, newIds.map((id) => ({ nodeId: id, text: `P ${outline.nodes[id].text}` })));
    expect(staleIds(d, outline)).toEqual([]);
    const o2 = updateNodeText(outline, newIds[1], "Public health");
    expect(staleIds(d, o2)).toEqual([newIds[1]]);
    d = replaceBlock(d, newIds[0], "Intro");
    expect(assemble(d, o2)[0].text).toBe("Intro");
    expect(assemble(d, removeNode(o2, newIds[1]))).toHaveLength(3);
  });

  it("keeps a block stale if the node changed during generation", () => {
    const { outline, newIds } = sample();
    const o2 = updateNodeText(outline, newIds[0], "Changed");
    const d = mergeBlocks(emptyDraft(), o2, [{ nodeId: newIds[0], text: "x", sourceKey: "claim||Cities should ban cars" }]);
    expect(staleIds(d, o2)).toContain(newIds[0]);
  });

  it("matches between text and outline selections", () => {
    const { outline, newIds } = sample();
    const d = mergeBlocks(emptyDraft(), outline, [{ nodeId: newIds[0], text: "x" }]);
    expect(matchNode(outline, newIds[0])).toBe(newIds[0]);
    expect(matchBlock(d, newIds[1])).toBeNull();
    expect(matchBlock(d, newIds[0])).toBe(newIds[0]);
  });
});
