// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { tokenMaskSvg } from "../src/lib/tool3";

describe("tool_3 per-token mask SVG", () => {
  it("paints elements by the token's weight and makes unannotated elements transparent", () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect fill="blue" opacity="0.5" data-attn="0:1 1:0.5"/><g data-attn="1:1"><circle fill="red"/></g><path fill="none" stroke="green" data-attn="0:1"/><rect fill="url(#glow)"/></svg>`;
    const out = tokenMaskSvg(svg, 1, 2, 1);
    expect(out).toContain("fill:rgb(128,128,128)");
    expect(out).toContain("fill:rgb(255,255,255)");
    expect(out).toContain("fill:none;stroke:rgb(0,0,0)"); // annotated, but not for this token
    expect(out).toContain(`fill="url(#glow)" style=";mix-blend-mode:lighten;fill:none;stroke:none"`); // unannotated overlay: transparent
    expect(out).toContain(`fill="black"`);
    expect(out).not.toContain("opacity");
  });
});
