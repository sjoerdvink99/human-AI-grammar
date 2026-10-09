import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanList } from "../server/model1.ts";
import { sanitizeSvg } from "../server/model3.ts";
import { composeRequest } from "../server/tool1.ts";
import { matchStyles } from "../server/tool2.ts";
import { DEFAULT_GENERATION_STYLES, STYLE_CATALOG } from "../server/styles.ts";
import { composeSubjectPalette } from "../src/palette.ts";

test("style catalog has 125 unique styles; defaults are photo, painting, collage", () => {
  assert.equal(new Set(STYLE_CATALOG).size, 125);
  assert.equal(DEFAULT_GENERATION_STYLES.length, 3);
  for (const s of DEFAULT_GENERATION_STYLES) assert.ok(STYLE_CATALOG.includes(s));
});

test("cleanList trims numbering, dedupes and caps", () => {
  assert.deepEqual(cleanList(["1. Flood", "flood", " - Rain ", 3, "Storm"], 2), ["Flood", "Rain"]);
});

test("tool_1 compose: subjects × default styles (processes 4–7, 14)", () => {
  const p = composeRequest({ source: "keyword", subjects: ["flood", "rescue boat"] });
  assert.equal(p.length, 6);
  assert.equal(p[0].text, "flood, editorial photograph");
});

test("tool_1 compose: one subject × chosen styles (processes 11–13)", () => {
  const p = composeRequest({ source: "defaultStyle", subjects: ["hope"], styles: ["watercolor", "ukiyo-e"] });
  assert.deepEqual(p.map((x) => x.text), ["hope, watercolor", "hope, ukiyo-e"]);
  assert.throws(() => composeRequest({ source: "defaultStyle", subjects: ["hope"], styles: [] }));
});

test("custom prompt and headline are used as-is (processes 15, 16)", () => {
  const [p] = composeRequest({ source: "headline", subjects: ["City braces for record flood"] });
  assert.equal(p.text, "City braces for record flood");
  assert.equal(p.style, null);
});

test("tool_2 match ranks the most similar style first", () => {
  const kb = [{ name: "a", description: "" }, { name: "b", description: "" }, { name: "c", description: "" }];
  const emb = [[10, 0, 0], [0, 10, 0], [0, 0, 10]];
  assert.equal(matchStyles([0, 9, 1], kb, emb)[0].name, "b");
});

test("sanitizeSvg strips scripts and handlers, rejects non-SVG", () => {
  const svg = sanitizeSvg(
    'here: <svg viewBox="0 0 10 10" onload="x()"><script>alert(1)</script><rect width="10" height="10" fill="red"/>' +
      "<image href=\"http://evil\"/>" + " ".repeat(200) + "</svg> done",
  )!;
  assert.ok(svg.startsWith("<svg"));
  assert.ok(!svg.includes("script") && !svg.includes("onload") && !svg.includes("evil"));
  assert.equal(sanitizeSvg("no image"), null);
});

test("subject palette collects all selections without duplicates (process 17)", () => {
  assert.deepEqual(
    composeSubjectPalette({ keyword: ["Flood"], tone: ["fear"], keywordIcon: ["flood", "boat"], toneIcon: ["dark sky"] }),
    ["Flood", "fear", "boat", "dark sky"],
  );
});
