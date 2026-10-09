import { describe, expect, it } from "vitest";
import { extractSvg, innerSvg, sanitizeSvg, SvgValidationError } from "../server/svg";

describe("model SVG validation", () => {
  it("extracts SVG from fenced or chatty output", () => {
    expect(extractSvg("Here:\n```svg\n<svg><rect/></svg>\n```")).toBe("<svg><rect/></svg>");
    expect(extractSvg("ok <svg viewBox='0 0 1 1'><circle/></svg> done")).toBe("<svg viewBox='0 0 1 1'><circle/></svg>");
    expect(() => extractSvg("no image")).toThrow(SvgValidationError);
  });
  it("strips scripts, handlers and external references", () => {
    const s = sanitizeSvg(
      `<svg width="10" onload="x()"><script>alert(1)</script><image href="http://e.com/a.png"/><rect fill="url(http://x)" onclick="y()"/><use href="#a"/><foreignObject><div/></foreignObject></svg>`,
      { w: 512, h: 512 },
    );
    expect(s).not.toMatch(/script|onload|onclick|http:\/\/e|foreignObject|url\(http/);
    expect(s).toContain('href="#a"');
    expect(s).toContain('viewBox="0 0 512 512"');
  });
  it("rejects empty drawings", () => {
    expect(() => sanitizeSvg("<svg></svg>", { w: 10, h: 10 })).toThrow(SvgValidationError);
  });
  it("innerSvg returns children", () => {
    expect(innerSvg('<svg a="1"><rect/></svg>')).toBe("<rect/>");
  });
});
