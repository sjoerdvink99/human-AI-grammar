import { describe, expect, it } from "vitest";
import { composeRenderRequest, sanitizeSvg, selectScene, splitParagraphs } from "../server/tools";
import { extractJson } from "../server/llm";
import { SEED_PROJECT } from "../server/seed";

describe("tool_1 select (process 1)", () => {
  it("returns the scene's paragraphs and illustration", () => {
    const { scenePassage, sceneIllustration } = selectScene(SEED_PROJECT, "s2");
    const paras = splitParagraphs(SEED_PROJECT.story);
    expect(scenePassage).toBe([paras[2], paras[3]].join("\n\n"));
    expect(sceneIllustration?.id).toBe("ill-2");
  });
  it("rejects unknown scenes", () => {
    expect(() => selectScene(SEED_PROJECT, "nope")).toThrow();
  });
});

describe("tool_2 compose (process 3)", () => {
  it("builds a render request from prompt, focus, art direction and mode", () => {
    const req = composeRenderRequest({
      refinedPrompt: "Ember holds the lantern.",
      focus: { characters: [SEED_PROJECT.artDirection.characters[0]] },
      artDirection: SEED_PROJECT.artDirection,
      baseSvg: "<svg></svg>",
      editMode: "subtle",
      variantCount: 9,
    });
    expect(req.prompt).toContain("Ember (small fox");
    expect(req.style).toContain("flat storybook");
    expect(req.palette).toEqual(SEED_PROJECT.artDirection.palette);
    expect(req.variantCount).toBe(4);
    expect(req.mode).toBe("subtle");
  });
});

describe("output validation", () => {
  it("strips scripts, handlers and external refs from SVG", () => {
    const s = sanitizeSvg(
      'text <svg viewBox="0 0 1 1" onload="x()"><script>alert(1)</script><image href="http://evil/x.png"/><use href="#a"/></svg> trailing',
    );
    expect(s).not.toMatch(/script|onload|evil/);
    expect(s).toContain('href="#a"');
    expect(s.startsWith("<svg")).toBe(true);
    expect(s).toContain("xmlns");
  });
  it("rejects non-SVG", () => {
    expect(() => sanitizeSvg("hello")).toThrow();
  });
  it("extracts JSON from fenced replies", () => {
    expect(extractJson('Sure:\n```json\n{"a": 1}\n```')).toEqual({ a: 1 });
  });
});
