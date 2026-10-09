import { test } from "node:test";
import assert from "node:assert/strict";
import { composeImagePrompts, expandPreferredPrompts } from "../shared/compose.ts";
import { DEFAULT_CONTROLS, SegmentationMapSchema, type Design } from "../shared/types.ts";
import { extractJson } from "../server/model.ts";
import { sanitizeSvg } from "../server/steps.ts";

test("tool compose: one prompt per direction including controls and requirements", () => {
  const ps = composeImagePrompts("keep the fireplace", DEFAULT_CONTROLS, ["liked prompt"], ["A", "B long direction"], "r1");
  assert.equal(ps.length, 2);
  assert.equal(ps[0].id, "r1-p1");
  assert.match(ps[1].text, /Scandinavian living room redesign: B long direction/);
  assert.match(ps[0].text, /Must satisfy: keep the fireplace/);
  assert.match(ps[0].text, /Keep walls, windows/);
});

test("tool expand: liked or bookmarked designs give preferred prompts", () => {
  const mk = (id: string, text: string): Design => ({ id, round: 1, status: "done", prompt: { id, direction: text, text } });
  const designs = [mk("a", "pa"), mk("b", "pb"), mk("c", "pc")];
  const out = expandPreferredPrompts(designs, {
    a: { liked: true, bookmarked: false },
    b: { liked: false, bookmarked: false },
    c: { liked: false, bookmarked: true },
  });
  assert.deepEqual(out, ["pa", "pc"]);
});

test("extractJson handles fenced output and validation rejects bad polygons", () => {
  const j = extractJson('Here:\n```json\n{"regions":[{"label":"floor","category":"structure","polygon":[[0,1],[1,1],[0.5,0.5]]}]}\n```');
  assert.ok(SegmentationMapSchema.safeParse(j).success);
  assert.ok(!SegmentationMapSchema.safeParse({ regions: [{ label: "x", category: "structure", polygon: [[0, 2]] }] }).success);
});

test("sanitizeSvg strips scripts and handlers", () => {
  const s = sanitizeSvg('<svg><script>alert(1)</script><rect onclick="x()" width="1"/><image href="http://evil"/></svg>', 800, 600);
  assert.ok(!s.includes("script"));
  assert.ok(!s.includes("onclick"));
  assert.ok(!s.includes("evil"));
  assert.match(s, /viewBox="0 0 800 600"/);
});
