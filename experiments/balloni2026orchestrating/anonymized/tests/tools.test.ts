import { describe, expect, it } from "vitest";
import { composeComposite, mergeIntoGallery, normalizeSvg, splitComposite } from "../server/compose";
import { composeFeedback, scoreImages, validateGraphs } from "../server/pipeline";
import type { ImageItem } from "../src/types";

const svg = (color: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs><linearGradient id="g"><stop offset="0" stop-color="${color}"/></linearGradient></defs><rect width="512" height="512" fill="url(#g)"/><script>alert(1)</script></svg>`;

describe("normalizeSvg", () => {
  it("sanitizes and sizes", () => {
    const out = normalizeSvg("here you go: " + svg("red"));
    expect(out).not.toContain("<script");
    expect(out).toContain('width="512"');
  });
  it("rejects non-svg", () => {
    expect(() => normalizeSvg("no image")).toThrow();
  });
});

describe("tool_2 compose / decompose", () => {
  const images: ImageItem[] = ["red", "blue", "green"].map((c, i) => ({ id: `img${i + 1}`, index: i, svg: normalizeSvg(svg(c)), versions: [] }));
  it("round-trips panels and offsets the mask", () => {
    const c = composeComposite(images, ["img1", "img3"], { img3: [{ x: 10, y: 20, w: 30, h: 40 }] }, "regions");
    expect(c.panels).toHaveLength(2);
    expect(c.mask).toEqual([
      { x: 0, y: 0, w: 512, h: 512 },
      { x: 512 + 24 + 10, y: 20, w: 30, h: 40 },
    ]);
    expect(c.svg).toContain('id="p0-g"');
    expect(c.svg).toContain('id="p1-g"');
    const panels = splitComposite(c.svg.replace("blue", "x").replace('stop-color="green"', 'stop-color="purple"'), c);
    expect(panels.img3).toContain("purple");
    const merged = mergeIntoGallery(images, panels);
    expect(merged[2].versions).toHaveLength(1);
    expect(merged[1].versions).toHaveLength(0);
  });
  it("fails when the model drops a panel", () => {
    const c = composeComposite(images, ["img1"], {}, "whole");
    expect(() => splitComposite('<svg xmlns="http://www.w3.org/2000/svg"></svg>', c)).toThrow(/lost panel/);
  });
});

describe("tool_1 evaluate / compose", () => {
  const graphs = validateGraphs(
    [
      { requirementIndex: 0, nodes: [{ id: "q1", question: "Is there a cat?", parent: null }, { id: "q2", question: "Is the cat black?", parent: "q1" }] },
      { requirementIndex: 1, nodes: [{ id: "q1", question: "Is there a moon?", parent: null }] },
    ],
    ["a cat", "black cat"].slice(0, 1).concat(["a moon"]),
  );
  it("scores with dependencies", () => {
    const answers = {
      a: { "r0.q1": "yes", "r0.q2": "yes", "r1.q1": "yes" },
      b: { "r0.q1": "no", "r0.q2": "yes", "r1.q1": "yes" }, // child yes overridden by failed parent
    } as const;
    const s = scoreImages(graphs, answers as any);
    expect(s.a).toBe(1);
    expect(s.b).toBeCloseTo(1 / 3);
    const fb = composeFeedback(graphs, answers as any, s);
    expect(fb.a).toMatch(/All requirements/);
    expect(fb.b).toMatch(/Is there a cat\?/);
  });
});
