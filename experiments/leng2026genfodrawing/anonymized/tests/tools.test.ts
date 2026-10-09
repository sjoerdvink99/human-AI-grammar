import { describe, expect, it } from "vitest";
import { selectTopTexts, sanitizeSvg, selectValidSvgs } from "../server/tools.ts";
import { extractJson } from "../server/provider.ts";

describe("tool_1 selectTopTexts", () => {
  it("ranks by score and drops near-duplicates", () => {
    const out = selectTopTexts(["Fresh coffee every day", "Fresh coffee every single day", "Wake up bold", "Meh"], [0.9, 0.85, 0.7, 0.1], 3);
    expect(out).toEqual(["Fresh coffee every day", "Wake up bold", "Meh"]);
  });
});

describe("tool_1 selectValidSvgs", () => {
  const good = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><rect width="10" height="10" fill="url(#g)"/><use href="#g"/></svg>`;
  it("keeps safe svgs, sets size, dedupes", () => {
    const out = selectValidSvgs([`Here:\n${good}`, good, "nope"], 800, 1000);
    expect(out).toHaveLength(1);
    expect(out[0]).toContain('width="800"');
  });
  it("rejects scripts, event handlers and external refs", () => {
    expect(sanitizeSvg(good.replace("<rect", "<script>x</script><rect"), 10, 10)).toBeNull();
    expect(sanitizeSvg(good.replace("<rect", '<rect onclick="x()"'), 10, 10)).toBeNull();
    expect(sanitizeSvg(good.replace('href="#g"', 'href="http://evil"'), 10, 10)).toBeNull();
  });
});

describe("extractJson", () => {
  it("reads fenced and prose-wrapped JSON", () => {
    expect(extractJson('Sure!\n```json\n{"a":[1,{"b":"}"}]}\n```')).toEqual({ a: [1, { b: "}" }] });
    expect(extractJson('x {"k": 2} y')).toEqual({ k: 2 });
  });
});

describe("sanitizeSvg idempotence and well-formedness", () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#f00"/></svg>`;
  it("can be applied twice without duplicate attributes", () => {
    const once = sanitizeSvg(svg, 800, 1000)!;
    const twice = sanitizeSvg(once, 800, 1000)!;
    expect(twice.match(/preserveAspectRatio/g)).toHaveLength(1);
    expect(twice.match(/ width=/g)).toHaveLength(2); // svg + rect
  });
  it("rejects malformed XML", () => {
    expect(sanitizeSvg(svg.replace("<rect", "<rect a=\"1\" a=\"2\""), 10, 10)).toBeNull();
    expect(sanitizeSvg(svg.replace("/>", ">"), 10, 10)).toBeNull();
  });
});
