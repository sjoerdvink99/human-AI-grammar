import { describe, expect, it } from "vitest";
import { tool1Extract } from "../server/tool";
import { parseJsonLoose } from "../server/llm";
import { sanitizeSvg, stripBase, restoreBase, wrapRaster, BASE_PLACEHOLDER } from "../shared/svg";
import { validateEditType, validateProfile, validateScores, validateSelection } from "../server/validate";

describe("tool_1 extract", () => {
  it("extracts content terms and bigrams, ranked by count", () => {
    const r = tool1Extract("Reusable coffee cups on campus. Coffee cups everywhere, campus cafés.");
    const terms = r.terms.map((t) => t.term);
    expect(terms[0]).toBe("coffee");
    expect(terms).toContain("coffee cups");
    expect(terms).not.toContain("on");
  });
  it("merges profile terms (process 7)", () => {
    const r = tool1Extract("autumn launch", ["Sustainability"]);
    expect(r.terms.map((t) => t.term)).toContain("sustainability");
  });
  it("is deterministic", () => {
    expect(tool1Extract("a red fox jumps")).toEqual(tool1Extract("a red fox jumps"));
  });
});

describe("model output validation", () => {
  const rec = tool1Extract("red fox forest night");
  it("requires a score for every term and clamps to [0,1]", () => {
    const scores = rec.terms.map((t) => ({ term: t.term, relevance: 2, concreteness: -1 }));
    const s = validateScores({ scores }, rec);
    expect(s.relevance.fox).toBe(1);
    expect(s.concreteness.fox).toBe(0);
    expect(() => validateScores({ scores: scores.slice(1) }, rec)).toThrow();
  });
  it("selections only refer into the record", () => {
    expect(validateSelection({ terms: ["fox", "unicorn"] }, rec).terms).toEqual(["fox"]);
    expect(() => validateSelection({ terms: ["unicorn"] }, rec)).toThrow();
  });
  it("edit type is from the fixed set", () => {
    expect(validateEditType({ editType: "Recolor" })).toBe("recolor");
    expect(() => validateEditType({ editType: "explode" })).toThrow();
  });
  it("profile drops invalid colours", () => {
    const p = validateProfile({ name: "A", summary: "B", keywords: ["k"], palette: ["#fff", "blue"] });
    expect(p.palette).toEqual(["#fff"]);
  });
  it("parses fenced JSON", () => {
    expect(parseJsonLoose('Sure:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});

describe("svg handling", () => {
  it("strips scripts and handlers", () => {
    const s = sanitizeSvg('x <svg><script>alert(1)</script><rect onclick="x()"/></svg> y');
    expect(s).not.toMatch(/script|onclick/);
    expect(s).toMatch(/viewBox/);
  });
  it("rejects non-svg", () => {
    expect(() => sanitizeSvg("no image")).toThrow();
  });
  it("round-trips the base raster placeholder", () => {
    const svg = wrapRaster("data:image/png;base64,AAAA", 10, 10);
    const { compact, data } = stripBase(svg);
    expect(compact).toContain(BASE_PLACEHOLDER);
    expect(restoreBase(compact, data)).toBe(svg);
  });
});
