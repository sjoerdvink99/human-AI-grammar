import { describe, expect, it } from "vitest";
import {
  ROOT_ID,
  addManualNode,
  applyChildren,
  applyExpansion,
  attachScoredNode,
  childrenOf,
  composeGraph,
  cosine,
  descendants,
  extractNodeRecord,
  extractSubgraph,
  graphOutline,
} from "../shared/tools";
import { composeChildrenPrompt, composeExpandPrompt, composeInitialPrompt } from "../server/prompts";

const ideas = [
  { title: "Bike lanes", description: "Protected lanes", kind: "idea" as const },
  { title: "Parking pricing", description: "Raise fees", kind: "idea" as const },
  { title: "Who loses?", description: "Shops worry", kind: "question" as const },
  { title: "bike lanes", description: "dup", kind: "idea" as const },
];

describe("process 1 compose", () => {
  it("builds a rooted graph and drops duplicate titles", () => {
    const g = composeGraph("Reduce traffic", ideas);
    expect(g.nodes).toHaveLength(4);
    expect(g.nodes[0].id).toBe(ROOT_ID);
    expect(childrenOf(g, ROOT_ID)).toHaveLength(3);
    expect(composeInitialPrompt("Reduce traffic")).toContain("Reduce traffic");
  });
});

describe("process 2 modify", () => {
  const g = composeGraph("T", ideas);
  const [a, b] = childrenOf(g, ROOT_ID);
  it("adds a node, falling back to root for unknown parent", () => {
    const g2 = applyExpansion(g, { action: "add", parentId: "nope", title: "New", description: "", rationale: "r" });
    expect(childrenOf(g2, ROOT_ID)).toHaveLength(4);
  });
  it("adds a cross-link and rejects invalid links", () => {
    const g2 = applyExpansion(g, { action: "link", sourceId: a.id, targetId: b.id, relation: "trade-off", rationale: "r" });
    expect(g2.edges.filter((e) => e.crossLink)).toHaveLength(1);
    expect(() => applyExpansion(g2, { action: "link", sourceId: b.id, targetId: a.id, rationale: "r" })).toThrow();
    expect(() => applyExpansion(g, { action: "link", sourceId: "x", targetId: a.id, rationale: "r" })).toThrow();
    expect(graphOutline(g2)).toContain("Cross-links");
  });
  it("composes a prompt from topic, map and strategy", () => {
    const p = composeExpandPrompt(g, "T", "connect");
    expect(p).toContain(a.id);
    expect(p).toContain("link");
  });
});

describe("processes 3–5 modify", () => {
  const g = composeGraph("T", ideas);
  const a = childrenOf(g, ROOT_ID)[0];
  it("adds a manual node", () => {
    const g2 = addManualNode(g, { kind: "note", title: "Mine", description: "", parentId: a.id });
    expect(childrenOf(g2, a.id)[0].origin).toBe("human");
    expect(() => addManualNode(g, { kind: "note", title: " ", description: "", parentId: a.id })).toThrow();
  });
  it("adds generated children without duplicates", () => {
    const g2 = applyChildren(g, { parentId: a.id, children: [ideas[0], ideas[1], { ...ideas[1], title: "PARKING PRICING" }] });
    expect(childrenOf(g2, a.id)).toHaveLength(2);
    expect(composeChildrenPrompt(g2, a.id, 3)).toContain("do not repeat");
  });
  it("cosine and scored attach", () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
    expect(cosine([0, 0], [1, 1])).toBe(0);
    const g2 = attachScoredNode(g, { nodeIds: [a.id] }, "contradicts", { title: "No", description: "" }, 0.4);
    const c = childrenOf(g2, a.id)[0];
    expect(c.kind).toBe("counterpoint");
    expect(c.score).toBe(0.4);
    expect(g2.edges.at(-1)!.weight).toBe(0.4);
  });
});

describe("processes 7–8 extract", () => {
  const g = applyChildren(composeGraph("T", ideas), { parentId: ROOT_ID, children: [] });
  const a = childrenOf(g, ROOT_ID)[0];
  it("extracts an induced subgraph", () => {
    const sub = extractSubgraph(g, { nodeIds: [ROOT_ID, a.id] });
    expect(sub.nodes).toHaveLength(2);
    expect(sub.edges).toHaveLength(1);
    expect(descendants(g, ROOT_ID)).toHaveLength(4);
  });
  it("extracts a node record", () => {
    const n = extractNodeRecord(g, { nodeIds: [a.id] });
    expect(n.title).toBe(a.title);
    expect(n.parentTitle).toBe("T");
    expect(n.neighbors.length).toBe(1);
  });
});
