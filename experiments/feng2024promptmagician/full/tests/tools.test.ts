import { describe, expect, it } from "vitest";
import { sampleParameters } from "../shared/tools/sample";
import { mulberry32 } from "../shared/tools/rng";
import { retrieveTopK } from "../shared/tools/retrieve";
import { layout2D } from "../shared/tools/layout";
import { agglomerativeCluster, cutLevels } from "../shared/tools/cluster";
import { promptKeywords, promptContains } from "../shared/tools/keywords";
import { buildIdf, groupKeywords, modifierPhrases } from "../shared/tools/tfidf";
import { recommendKeywords } from "../shared/tools/recommend";
import { findSpans } from "../shared/tools/spans";
import { buildEvaluationTexts, rateImages, filterByRanges, ratingHistogram } from "../shared/tools/evaluate";
import { visibleIds, semanticZoomLevel } from "../shared/tools/semanticZoom";
import { sanitizeSvg } from "../server/model1Generate";

describe("tool select: sampleParameters", () => {
  it("covers the guidance range and respects count", () => {
    const p = sampleParameters({ guidanceMin: 4, guidanceMax: 12, count: 4 }, mulberry32(1));
    expect(p).toHaveLength(4);
    for (const x of p) expect(x.guidanceScale).toBeGreaterThanOrEqual(4), expect(x.guidanceScale).toBeLessThanOrEqual(12);
    expect(p[0].guidanceScale).toBeLessThan(p[3].guidanceScale);
    expect(new Set(p.map((x) => x.seed)).size).toBe(4);
  });
});

describe("tool match: retrieveTopK", () => {
  it("returns most similar first", () => {
    const r = retrieveTopK([1, 0], [[0, 1], [1, 0.1], [0.5, 0.5]], 2);
    expect(r.map((x) => x.index)).toEqual([1, 2]);
  });
});

describe("tool translate/assign: layout + clusters", () => {
  const vecs = [...Array(10)].map((_, i) => (i < 5 ? [1, 0, i * 0.01] : [0, 1, i * 0.01]));
  const pts = layout2D(vecs);
  it("layout is in the unit square", () => {
    for (const p of pts) expect(p.x).toBeGreaterThanOrEqual(0), expect(p.y).toBeLessThanOrEqual(1);
  });
  it("two groups separate at k=2", () => {
    const cuts = cutLevels(pts, agglomerativeCluster(pts), [2, 4]);
    const sets = cuts[0].groups.map((g) => new Set(g.members.map((m) => (m < 5 ? "a" : "b"))));
    expect(sets.every((s) => s.size === 1)).toBe(true);
    expect(cuts[1].groups.every((g) => g.parentIndex !== undefined && g.parentIndex >= 0)).toBe(true);
  });
});

describe("keywords and TF-IDF", () => {
  const prompts = ["a fox in a snowy forest, watercolor, soft lighting", "a cat on a sofa, watercolor, 8k", "a castle, oil painting, soft lighting"];
  it("splits modifier phrases and subject words", () => {
    expect(promptKeywords(prompts[0])).toEqual(["fox", "snowy", "forest", "watercolor", "soft lighting"]);
  });
  it("ranks recurring keywords in a group", () => {
    const k = groupKeywords(prompts.slice(0, 2), buildIdf(prompts), 5);
    expect(k[0].keyword).toBe("watercolor");
  });
  it("modifier phrases exclude subject chunks", () => {
    const m = modifierPhrases(prompts);
    expect(m.has("watercolor")).toBe(true);
    expect(m.has("fox")).toBe(false);
  });
  it("recommendation drops keywords already in the prompt", () => {
    const { recommended } = recommendKeywords("a dog, watercolor", [
      { clusterId: "L0-C0", keywords: [{ keyword: "watercolor", importance: 2 }, { keyword: "soft lighting", importance: 1 }] },
    ]);
    expect(recommended.map((r) => r.keyword)).toEqual(["soft lighting"]);
    expect(recommended[0].clusterIds).toEqual(["L0-C0"]);
  });
  it("matches whole words only and finds spans", () => {
    expect(promptContains("a cat, catacombs", "cat")).toBe(true);
    expect(promptContains("catacombs", "cat")).toBe(false);
    expect(findSpans("a fox, soft lighting, fox", ["fox", "soft lighting"])).toEqual([[2, 5], [7, 20], [22, 25]]);
  });
});

describe("evaluation", () => {
  it("supplies a negation when one keyword is given", () => {
    expect(buildEvaluationTexts("bright").keywords).toEqual(["bright", "not bright"]);
    expect(buildEvaluationTexts("bright", "dark").texts[1]).toBe("an image that is dark");
    expect(() => buildEvaluationTexts("  ")).toThrow();
  });
  it("rates with softmax over cosine similarities", () => {
    const r = rateImages({ a: [1, 0], b: [0, 1] }, [[1, 0], [0, 1]]);
    expect(r.a).toBeGreaterThan(0.99);
    expect(r.b).toBeLessThan(0.01);
    expect(ratingHistogram([0.1, 0.12, 0.99], 10)[1].count).toBe(2);
  });
  it("filters by the intersection of ranges", () => {
    const ids = filterByRanges(["a", "b", "c"], [
      { ratings: { a: 0.9, b: 0.2, c: 0.8 }, range: [0.5, 1] },
      { ratings: { a: 0.1, b: 0.5, c: 0.7 }, range: [0.6, 1] },
      { ratings: {}, range: null },
    ]);
    expect(ids).toEqual(["c"]);
  });
});

describe("semantic zoom", () => {
  const levels = [
    { k: 2, clusters: [{ id: "L0-C0", level: 0, members: ["a", "b", "c", "d"], cx: 0, cy: 0, keywords: [] }] },
    { k: 4, clusters: [{ id: "L1-C0", level: 1, members: ["a", "b"], cx: 0, cy: 0, keywords: [] }, { id: "L1-C1", level: 1, members: ["c", "d"], cx: 0, cy: 0, keywords: [] }] },
  ];
  it("reveals more images and finer levels when zooming in", () => {
    expect(semanticZoomLevel(1, levels).levelIndex).toBe(0);
    expect(semanticZoomLevel(3, levels).levelIndex).toBe(1);
    expect(visibleIds(levels, 1, new Set()).size).toBeLessThan(visibleIds(levels, 4, new Set()).size);
  });
});

describe("model_1 output validation", () => {
  it("strips scripts, handlers and external refs", () => {
    const s = sanitizeSvg('```<svg viewBox="0 0 1 1"><script>x</script><rect onclick="y" /><image href="http://e/x.png"/><use href="#a"/></svg>```');
    expect(s).not.toMatch(/script|onclick|e\/x\.png/);
    expect(s).toMatch(/href="#a"/);
    expect(s).toMatch(/xmlns/);
    expect(() => sanitizeSvg("no image")).toThrow();
  });
});
