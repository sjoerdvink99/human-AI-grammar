import { describe, expect, it } from "vitest";
import {
  composeImagePrompts,
  composeScriptPrompt,
  composeShotImagePrompts,
  composeStoryboard,
  locateSpans,
  sanitizeSvg,
  storyboardToHtml,
  translateHighlight,
} from "./tools";
import type { Premise, VisualDetails } from "./types";

const premise: Premise = {
  title: "Harbor Rising",
  logline: "A town faces the sea.",
  framing: "human_interest",
  angle: "Through a fisher's eyes",
  target_audience: "general",
  tone: "warm",
  duration_seconds: 90,
  key_messages: ["Sea levels rose 20cm", "Fishers lose income"],
  characters: [{ name: "Ana", role: "fisher", description: "60s" }],
  setting: "Small harbor town",
};
const script = "SCENE 1\nNARRATOR: Sea levels rose 20cm here.\nANA: I lose income every storm.";

describe("tool steps", () => {
  it("composeScriptPrompt includes all premise parts", () => {
    const s = composeScriptPrompt(premise);
    expect(s).toContain("Harbor Rising");
    expect(s).toContain("Human interest");
    expect(s).toContain("Ana (fisher)");
    expect(s).toContain("2. Fishers lose income");
  });

  it("locateSpans keeps only exact substrings and computes offsets", () => {
    const spans = locateSpans(script, [
      { text: "Sea levels rose 20cm", element_kind: "key_message", element: "Sea levels rose 20cm" },
      { text: "not in script", element_kind: "key_message", element: "Fishers lose income" },
      { text: "ANA", element_kind: "character", element: "Ana" },
    ]);
    expect(spans).toHaveLength(2);
    expect(script.slice(spans[0].start, spans[0].end)).toBe(spans[0].text);
  });

  it("translateHighlight reconstructs the script and reports coverage", () => {
    const spans = locateSpans(script, [{ text: "Sea levels rose 20cm", element_kind: "key_message", element: "Sea levels rose 20cm" }]);
    const hs = translateHighlight(script, spans, premise);
    expect(hs.segments.map((s) => s.text).join("")).toBe(script);
    expect(hs.coverage.find((c) => c.element === "Fishers lose income")?.count).toBe(0);
    expect(hs.coverage.find((c) => c.element === "Sea levels rose 20cm")?.count).toBe(1);
  });

  const vd: VisualDetails = {
    style: "flat vector",
    color_palette: ["#123456"],
    characters: [{ name: "Ana", appearance: "grey hair", clothing: "yellow raincoat" }],
    backgrounds: [{ name: "Harbor", description: "boats", lighting: "dusk" }],
  };

  it("composeImagePrompts makes one prompt per character and background", () => {
    const ps = composeImagePrompts(vd);
    expect(ps.map((p) => p.key)).toEqual(["character:Ana", "background:Harbor"]);
  });

  it("composeShotImagePrompts attaches reference images and storyboard composes", () => {
    const shots = [{ shot_number: 1, background: "Harbor", characters: ["Ana"], camera: "wide", action: "Ana looks out", narration: "", duration_seconds: 4 }];
    const ps = composeShotImagePrompts(shots, vd, [{ key: "character:Ana", name: "Ana", prompt: "", svg: "<svg/>", status: "done" }], []);
    expect(ps[0].references).toHaveLength(1);
    expect(ps[0].prompt).toContain("yellow raincoat");
    const sb = composeStoryboard(script, shots, [{ key: "shot:1", name: "Shot 1", prompt: "", svg: "<svg></svg>", status: "done" }], { title: "T", style: "s" });
    expect(sb.shots[0].svg).toBe("<svg></svg>");
    expect(storyboardToHtml(sb)).toContain("Shot 1");
  });

  it("sanitizeSvg strips scripts and handlers", () => {
    const s = sanitizeSvg('Here: <svg viewBox="0 0 1 1" onload="x()"><script>alert(1)</script><rect/></svg> done');
    expect(s).not.toBeNull();
    expect(s).not.toContain("script");
    expect(s).not.toContain("onload");
    expect(s).toContain("xmlns");
    expect(sanitizeSvg("no svg")).toBeNull();
  });
});
