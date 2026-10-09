import { describe, expect, it } from "vitest";
import {
  AXES,
  clusterHierarchy,
  combineVectors,
  composeCriteria,
  cutTree,
  evaluateCriteria,
  extractKeywords,
  histogram,
  labelClusters,
  matchKeyword,
  matchKeywordCells,
  matchRelevance,
  projectPCA,
  sanitizeSvg,
  selectByRange,
  selectRequests,
  summarizeSelection,
  validateVector,
} from "./tools";
import { DEFAULT_CONFIG, type GenerationRequest, type PromptRow } from "./types";

const rows: PromptRow[] = [
  { id: "a", prompt: "a lighthouse on a cliff, stormy sea, dramatic sky", detail: 4, palette: "cool blues" },
  { id: "b", prompt: "a lighthouse at sunset, calm water, minimalist", detail: 2, palette: "warm sunset" },
  { id: "c", prompt: "a bowl of ramen, steam, top view", detail: 3, palette: "warm sunset" },
];

const vec = (hot: number[]) => AXES.map((_, i) => (hot.includes(i) ? 9 : 1));

describe("process 1 tools", () => {
  it("selectRequests retrieves similar rows first and appends their modifiers", () => {
    const reqs = selectRequests("a lighthouse", { ...DEFAULT_CONFIG, imageCount: 4, modifiersPerVariant: 2 }, rows);
    expect(reqs).toHaveLength(4);
    expect(["a", "b"]).toContain(reqs[0].sourceRowId);
    expect(reqs[0].prompt.startsWith("a lighthouse, ")).toBe(true);
    expect(reqs[0].modifiers).toHaveLength(2);
    // deterministic
    expect(selectRequests("a lighthouse", { ...DEFAULT_CONFIG, imageCount: 4 }, rows)).toEqual(
      selectRequests("a lighthouse", { ...DEFAULT_CONFIG, imageCount: 4 }, rows),
    );
  });

  it("matchRelevance scores images that share the prompt's concepts higher", () => {
    const reqs = selectRequests("x", { ...DEFAULT_CONFIG, imageCount: 2 }, rows);
    const recs = matchRelevance(vec([0, 1]), { i1: vec([0, 1]), i2: vec([5]) }, reqs, [
      { id: "i1", requestId: reqs[0].id, svg: "" },
      { id: "i2", requestId: reqs[1].id, svg: "" },
    ]);
    expect(recs[0].relevance).toBeGreaterThan(recs[1].relevance);
  });

  it("projects, clusters, extracts and labels", () => {
    const emb = { i1: vec([0]), i2: vec([0, 1]), i3: vec([20]), i4: vec([20, 21]) };
    const combined = combineVectors(emb, emb);
    const layout = projectPCA(combined);
    expect(layout).toHaveLength(4);
    for (const p of layout) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(1);
    }
    const tree = clusterHierarchy(combined);
    const two = cutTree(tree, 2).map((c) => c.imageIds.sort().join());
    expect(two.sort()).toEqual(["i1,i2", "i3,i4"]);
    const mk = (id: string, prompt: string): GenerationRequest => ({
      id, prompt, modifiers: [], sourceRowId: "", sourcePrompt: "", similarity: 1, detail: 3, palette: "p", style: "flat", seed: 1,
    });
    const records = [
      { imageId: "i1", request: mk("r1", "cat, red"), relevance: 1 },
      { imageId: "i2", request: mk("r2", "cat, red, soft"), relevance: 1 },
      { imageId: "i3", request: mk("r3", "cat, blue"), relevance: 1 },
      { imageId: "i4", request: mk("r4", "cat, blue"), relevance: 1 },
    ];
    const { keywords, scores } = extractKeywords(records, tree);
    expect(keywords).not.toContain("cat"); // shared by all → not informative
    const { labels } = labelClusters(tree, scores);
    const labelOf = (ids: string) => labels.find((l) => cutTree(tree, 2).find((c) => c.imageIds.sort().join() === ids)!.id === l.nodeId)!.label;
    expect(labelOf("i1,i2")).toContain("red");
    expect(labelOf("i3,i4")).toContain("blue");

    const summary = summarizeSelection(["i1", "i2"], records);
    expect(summary.keywords[0].keyword).toMatch(/cat|red/);
    expect(summary.table).toHaveLength(2);
    expect(matchKeywordCells(["soft"], summary)).toEqual([{ keyword: "soft", imageId: "i2" }]);
    expect(matchKeyword("blue", records).sort()).toEqual(["i3", "i4"]);
  });
});

describe("process 2 tools", () => {
  it("composes, evaluates, bins and selects", () => {
    expect(composeCriteria(["warm colours", " ", "an image of a dog"])).toEqual(["an image that is warm colours", "an image that is a dog"]);
    const scores = evaluateCriteria([vec([0])], { a: vec([0]), b: vec([3]) });
    expect(scores.a).toBeGreaterThan(scores.b);
    expect(histogram(Object.values(scores), 10).reduce((s, b) => s + b.count, 0)).toBe(2);
    expect(selectByRange(scores, [scores.a - 0.01, 1])).toEqual(["a"]);
  });
});

describe("validation of model output", () => {
  it("sanitizes svg", () => {
    const svg = sanitizeSvg('junk <svg viewBox="0 0 256 256"><script>x</script><rect onclick="a()"/><circle/></svg> trailing');
    expect(svg).not.toContain("script");
    expect(svg).not.toContain("onclick");
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(sanitizeSvg("<svg></svg>")).toBeNull();
  });
  it("validates vectors", () => {
    expect(validateVector(AXES.map(() => 12))?.every((x) => x === 9)).toBe(true);
    expect(validateVector([1, 2])).toBeNull();
  });
});
