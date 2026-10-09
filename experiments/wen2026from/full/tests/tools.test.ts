import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeRecipe, renderRecipe, encodeWav, SAMPLE_RATE, LOOP_SECONDS } from "../server/soundSynth.ts";
import { sanitizeSkyboxSvg } from "../server/svgSanitize.ts";

test("sound recipe is clamped and rendered to a normalised loop", () => {
  const r = sanitizeRecipe({ title: "t", layers: [
    { kind: "noise", colour: "brown", gain: 5, lowpass_hz: 1, swell_rate_hz: 0.1, swell_depth: 0.8 },
    { kind: "chimes", gain: 0.5, notes_hz: [523, 659], per_minute: 10, decay_s: 3 },
    { kind: "bogus" } as any,
  ] });
  assert.equal(r.layers.length, 2);
  assert.equal(r.layers[0].gain, 1);
  const pcm = renderRecipe(r);
  assert.equal(pcm.length, SAMPLE_RATE * LOOP_SECONDS);
  const peak = pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  assert.ok(peak > 0.7 && peak <= 0.81);
  const wav = encodeWav(pcm);
  assert.equal(wav.toString("ascii", 0, 4), "RIFF");
});

test("skybox SVG is sanitised and normalised", () => {
  const raw = 'Here: <svg viewBox="0 0 2048 1024" onload="x()"><script>evil()</script><defs><linearGradient id="g"/></defs>' +
    '<rect fill="url(#g)"/><rect/><circle/><path/><ellipse/><image href="http://x/y.png"/></svg> done';
  const s = sanitizeSkyboxSvg(raw);
  assert.ok(s.startsWith('<svg xmlns=') && s.includes('width="2048" height="1024"') && s.includes('xmlns:xlink'));
  assert.ok(!/script|onload|<image/.test(s));
  assert.ok(s.includes("url(#g)"));
  assert.throws(() => sanitizeSkyboxSvg("no svg here"));
});
