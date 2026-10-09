// Smoke test: runs process 2 on the sample sketch against the running server's /api/match.
import { binarize, composeElements, elementFeatures, extractComponents, selectMatches, translateSource } from '../shared/pipeline.js';
import { sampleSketch } from '../shared/synth.js';
import { HEIGHT, WIDTH } from '../shared/types.js';
const blank = { width: WIDTH, height: HEIGHT, data: new Uint8ClampedArray(WIDTH * HEIGHT * 4) };
const r7 = binarize(translateSource(blank, sampleSketch(), 'photo'));
const { components } = extractComponents(r7);
const r10 = composeElements(components, WIDTH);
const t = Date.now();
const res = await fetch('http://localhost:8787/api/match', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ elements: r10.map((e) => ({ id: e.id, box: e.box, features: elementFeatures(e, components, WIDTH, HEIGHT) })) }),
});
const body = await res.json();
if (!res.ok) throw new Error(body.error);
console.log(`${(Date.now() - t) / 1000}s`, selectMatches(body.scores).map((m) => `${m.elementId}:${m.cls}(${m.confidence.toFixed(2)})`).join(' '));
