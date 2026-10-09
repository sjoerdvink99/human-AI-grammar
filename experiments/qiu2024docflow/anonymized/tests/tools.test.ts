import { describe, expect, it } from "vitest";
import { kmeans } from "../src/lib/kmeans";
import { nameClusters } from "../src/lib/tfidf";
import { keywordMatch } from "../src/lib/keyword";
import { matchByCosine } from "../src/lib/vector";
import { composeThemeGraph } from "../src/lib/themeGraph";
import { defaultPipeline, documents, validatePipeline } from "../src/lib/pipeline";
import { project2d } from "../src/lib/project";
import type { Dataset, Themes } from "../src/lib/types";

const ds: Dataset = {
  name: "t",
  columns: ["id", "body"],
  rows: [
    { id: 1, values: { id: "a", body: "battery died quickly" } },
    { id: 2, values: { id: "b", body: "support was slow to answer" } },
  ],
};

describe("tools", () => {
  it("pipeline picks the longest column as text and round-trips through validation", () => {
    const g = defaultPipeline(ds);
    expect(documents(ds, g).map((d) => d.text)).toEqual(["battery died quickly", "support was slow to answer"]);
    expect(validatePipeline(JSON.parse(JSON.stringify(g)), ds).edges).toEqual(g.edges);
    expect(() => validatePipeline({ ...g, nodes: [...g.nodes, { id: "col:x", kind: "column", column: "x", label: "x" }] }, ds)).toThrow(/not in dataset/);
  });

  it("kmeans separates two obvious groups", () => {
    const a = kmeans([[0, 0], [0, 0.1], [5, 5], [5, 5.1]], 2);
    expect(a[0]).toBe(a[1]);
    expect(a[2]).toBe(a[3]);
    expect(a[0]).not.toBe(a[2]);
  });

  it("names clusters by distinctive terms", () => {
    const names = nameClusters(["battery dies", "battery drain", "slow support", "support rude"], [0, 0, 1, 1]);
    expect(names[0]).toContain("battery");
    expect(names[1]).toContain("support");
  });

  it("keyword match ANDs words and supports phrases", () => {
    const docs = documents(ds, defaultPipeline(ds));
    expect(keywordMatch("battery quickly", docs)).toHaveLength(1);
    expect(keywordMatch('"slow to answer"', docs)[0].rowId).toBe(2);
    expect(keywordMatch("battery support", docs)).toHaveLength(0);
  });

  it("cosine match ranks the closest document first and applies top-k", () => {
    const docs = [{ rowId: 1, text: "a" }, { rowId: 2, text: "b" }, { rowId: 3, text: "c" }];
    const r = matchByCosine([1, 0], docs, [[1, 0], [0, 1], [0.5, 0.5]], { topK: 2, minScore: -1 });
    expect(r).toHaveLength(2);
    expect(r[0].rowId).toBe(1);
  });

  it("theme graph links themes and sub-themes by shared documents", () => {
    const t: Themes = { docs: [1, 2, 3].map((rowId) => ({ rowId, text: "" })), extractions: [], vectors: [], assignments: [0, 0, 1], names: ["A", "B"] };
    const s: Themes = { docs: [1, 2].map((rowId) => ({ rowId, text: "" })), extractions: [], vectors: [], assignments: [0, 1], names: ["x", "y"] };
    const g = composeThemeGraph(t, s, { minShared: 1, showUnlinked: false });
    expect(g.edges.map((e) => `${e.from}>${e.to}`)).toEqual(["t0>s0", "t0>s1"]);
    expect(g.nodes.find((n) => n.id === "t1")).toBeUndefined();
  });

  it("projects vectors to 2-D", () => {
    const vs = Array.from({ length: 20 }, (_, i) => [i % 2, (i * 7) % 5, i / 20]);
    const p = project2d(vs);
    expect(p).toHaveLength(20);
    expect(p.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
    expect(project2d(vs.slice(0, 5))).toHaveLength(5);
  });
});
