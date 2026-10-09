import { describe, expect, it } from "vitest";
import { scoreCandidates, selectSparks } from "../src/analysis.ts";
import { composeDeck, composeRationaleSlide, wrap } from "../src/compose.ts";
import { extractJson } from "../server/llm.ts";
import { sanitizeSvg, validatePerspective } from "../server/steps.ts";

describe("tool_2", () => {
  const e = [[1, 0, 0], [0.99, 0.1, 0], [0, 1, 0], [0, 0, 1]];
  it("scores near-duplicates lower", () => {
    const s = scoreCandidates(e);
    expect(s[0]).toBeLessThan(s[2]);
  });
  it("selects diverse sparks", () => {
    const sp = selectSparks(e, scoreCandidates(e), 3);
    expect(sp).toHaveLength(3);
    expect(sp.includes(0) && sp.includes(1)).toBe(false);
  });
});

describe("tool_3", () => {
  it("wraps text", () => expect(wrap("a b c d e f", 3)).toEqual(["a b", "c d", "e f"]));
  it("composes a rationale slide and deck", () => {
    const s = composeRationaleSlide("One <thing>. Two.", "x");
    expect(s).toContain("&lt;thing&gt;");
    expect(composeDeck("t", [s])).toContain("<section>");
  });
});

describe("model output validation", () => {
  it("extracts fenced JSON", () => expect(extractJson('hi ```json\n{"a":[1,"}"]}\n``` bye')).toEqual({ a: [1, "}"] }));
  it("drops uncited paper ids", () => {
    const p = validatePerspective(
      { title: "T", oneLiner: "O", narrative: "N", themes: [{ name: "A", description: "D", paperIds: ["p1", "zz"] }], futureDirections: ["f"] },
      new Set(["p1"]),
    );
    expect(p.themes[0].paperIds).toEqual(["p1"]);
  });
  it("sanitises svg", () => {
    const s = sanitizeSvg('<svg onload="x()"><script>bad()</script><image href="http://e/x.png"/></svg>');
    expect(s).not.toMatch(/script|onload|http/);
  });
});
