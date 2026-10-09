import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { applyEdits, parsePatch, serializePatch, PatchError } from "../shared/patch.ts";
import { renderPatch } from "../server/synth.ts";
import { spectrogramPng } from "../server/spectrogram.ts";
import { extractFeatures, evaluate, composeSuggestions } from "../server/features.ts";
import { validateSpec } from "../server/steps.ts";

const lib = fs.readdirSync("server/library").map((f) => fs.readFileSync(`server/library/${f}`, "utf8"));

test("every library preset parses and round-trips", () => {
  for (const text of lib) {
    const p = parsePatch(text);
    assert.deepEqual(parsePatch(serializePatch(p)), p);
  }
});

test("parser rejects unknown sections and bad values", () => {
  assert.throws(() => parsePatch("wobble x=1"), PatchError);
  assert.throws(() => parsePatch("osc1 wave=banana"), PatchError);
});

test("tool_1 modify clamps values and rejects invalid edits", () => {
  const r = applyEdits(lib[0], [
    { section: "filter", param: "cutoff", value: 99999, reason: "" },
    { section: "osc9", param: "level", value: 1, reason: "" },
  ]);
  assert.equal(parsePatch(r.patch).values.filter.cutoff, 18000);
  assert.equal(r.rejected.length, 1);
});

test("tool_2 translate renders audio and a PNG", () => {
  const s = renderPatch(parsePatch(lib[0]));
  assert.ok(s.length > 44100 * 0.5);
  assert.ok(s.every((x) => Number.isFinite(x)));
  const png = spectrogramPng(s);
  assert.equal(png.subarray(1, 4).toString(), "PNG");
});

test("tool_3/tool_4 detect a brighter reference", () => {
  const dark = parsePatch(lib[0]);
  const bright = parsePatch(lib[0]);
  bright.values.filter.cutoff = 9000;
  const { evaluation, comparisons } = evaluate(extractFeatures(renderPatch(dark)), extractFeatures(renderPatch(bright)));
  assert.match(evaluation, /brighter/);
  const spec = validateSpec({ brightness: 0.3 });
  const sugg = composeSuggestions(spec, comparisons);
  const b = sugg.find((s) => s.field === "brightness");
  assert.ok(b && b.suggested > 0.3);
});
