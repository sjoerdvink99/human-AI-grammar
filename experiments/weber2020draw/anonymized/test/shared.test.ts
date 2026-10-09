import { describe, expect, it } from "vitest";
import { countShapes, sanitizeSvg, validateParams } from "../src/shared/types.ts";
import { extractJson } from "../src/server/model.ts";
import { trainPrompt, translatePrompt } from "../src/server/steps.ts";

describe("validateParams (r3)", () => {
  it("clamps values and drops malformed primitives", () => {
    const p = validateParams({ background: [300, -2, "x"], primitives: [[0, 10, 10, 5, 5, 400, 999, 0, 0, 2], [1, 2], "bad", [0, NaN, 1, 1, 1, 0, 0, 0, 0, 1]] }, 100, 80);
    expect(p.background).toEqual([255, 0, 0]);
    expect(p.primitives).toHaveLength(1);
    expect(p.primitives[0]).toEqual([0, 10, 10, 5, 5, 40, 255, 0, 0, 1]);
  });
  it("rejects output with no primitives", () => {
    expect(() => validateParams({ primitives: [] }, 10, 10)).toThrow();
  });
});

describe("sanitizeSvg (r4)", () => {
  it("strips scripts, handlers and external refs", () => {
    const s = sanitizeSvg('ok <svg onload="x()"><script>alert(1)</script><image href="http://evil"/><rect/></svg> trailing');
    expect(s).not.toMatch(/script|onload|evil/);
    expect(s.startsWith("<svg")).toBe(true);
    expect(countShapes(s)).toBe(1);
  });
});

describe("prompts use only the preceding state", () => {
  const params = { width: 100, height: 80, background: [1, 2, 3] as [number, number, number], primitives: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 1]] };
  const region = { x: 1, y: 2, w: 30, h: 40 };
  it("refocus prompt carries budget r8 and current params", () => {
    const t = trainPrompt({ mode: "refocus", image: "", region, width: 100, height: 80, params, budget: 17 }, "/tmp/i.png");
    expect(t).toContain("exactly 17 primitives");
    expect(t).toContain("[[0,1,2,3,4,5,6,7,8,1]]");
  });
  it("translate prompt has no image", () => {
    expect(translatePrompt({ params, region })).not.toContain(".png");
  });
  it("extractJson handles fences", () => {
    expect(extractJson('here:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
});
