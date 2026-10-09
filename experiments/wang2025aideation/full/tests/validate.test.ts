import { describe, expect, it } from "vitest";
import { creativeScores } from "../shared/types.ts";
import { sanitizeSvg, validateDescriptions, validateKeywordsList } from "../server/validate.ts";
import { reducer, initialState } from "../client/src/state.ts";

const longText = "A towering citadel of weathered sandstone rises from dunes under a hazy amber sky.";

describe("creativeScores", () => {
  it("spreads n scores evenly across the range", () => {
    expect(creativeScores(0, 1, 5)).toEqual([0, 0.25, 0.5, 0.75, 1]);
    expect(creativeScores(0.9, 0.1, 3)).toEqual([0.1, 0.5, 0.9]);
    expect(creativeScores(-1, 2, 2)).toEqual([0, 1]);
  });
});

describe("validateDescriptions", () => {
  it("attaches scores and rejects too few items", () => {
    const raw = { descriptions: [{ title: "A", description: longText }, { title: "B", description: longText }] };
    expect(validateDescriptions(raw, [0.1, 0.9]).map((d) => d.creativeScore)).toEqual([0.1, 0.9]);
    expect(() => validateDescriptions(raw, [0, 0.5, 1])).toThrow();
  });
});

describe("validateKeywordsList", () => {
  const k = { theme: ["Desert"], content: ["citadel", "citadel"], artStyle: ["matte painting"], lighting: ["haze"], colorPalette: ["amber"], shotAngle: ["low angle"] };
  it("normalises and dedupes keywords", () => {
    const [out] = validateKeywordsList({ items: [k] }, 1);
    expect(out.theme).toEqual(["desert"]);
    expect(out.content).toEqual(["citadel"]);
  });
  it("requires one set per description", () => {
    expect(() => validateKeywordsList({ items: [k] }, 2)).toThrow();
  });
});

describe("sanitizeSvg", () => {
  it("extracts svg and strips scripts and handlers", () => {
    const body = '<rect width="640" height="360" fill="#123"/>'.repeat(10);
    const out = sanitizeSvg(`Here:\n<svg viewBox="0 0 640 360" onload="x()"><script>alert(1)</script>${body}<image href="http://evil/x.png"/></svg>`);
    expect(out).not.toMatch(/script|onload|evil/);
    expect(out).toMatch(/^<svg xmlns=/);
  });
  it("rejects non-svg output", () => {
    expect(() => sanitizeSvg("sorry")).toThrow();
  });
});

describe("reducer", () => {
  it("keeps the picked reference while paging the same keyword", () => {
    let s = reducer(initialState, { type: "setReferences", refs: { keyword: "fog", images: [], nextOffset: 0, loading: false } });
    s = reducer(s, { type: "pickReference", id: "r1" });
    s = reducer(s, { type: "setReferences", refs: { ...s.references!, loading: true } });
    expect(s.pickedReferenceId).toBe("r1");
    s = reducer(s, { type: "setReferences", refs: { keyword: "moss", images: [], nextOffset: 0, loading: true } });
    expect(s.pickedReferenceId).toBeUndefined();
  });
});
