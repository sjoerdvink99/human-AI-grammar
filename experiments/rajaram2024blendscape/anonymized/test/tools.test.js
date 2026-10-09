import test from 'node:test';
import assert from 'node:assert/strict';
import {
  removeBackground, defaultLayout, modifyLayout, translatePlacements, composeGeneratePrompt,
  composeComposite, composeRecord, extractRecord, composeLayoutGuide, refitLayout,
} from '../shared/tools.js';
import { sanitizeSvg, splitElements, buildLayers, applyRegionPatch } from '../server/svg.js';
import { validateSpec } from '../server/models.js';

function photo(w, h) {
  // white background with a red square in the middle
  const px = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 3; y < 7; y++) for (let x = 2; x < 8; x++) { const i = (y * w + x) * 4; px[i] = 200; px[i + 1] = 20; px[i + 2] = 20; }
  return px;
}

test('P1 tool extract: removes a plain background and crops to the product', () => {
  const { cutout, reference, bbox } = removeBackground(photo(10, 10), 10, 10);
  assert.deepEqual(bbox, { x: 2, y: 3, w: 6, h: 4 });
  assert.equal(cutout.length, 6 * 4 * 4);
  assert.equal(cutout[0], 200);
  assert.equal(reference[3], 255);
});

test('P6 tool modify: clamps, snaps, and keeps aspect ratio', () => {
  const layout = { canvas: { width: 400, height: 300 }, boxes: [{ product: 0, x: -50, y: 290, w: 100, h: 10 }] };
  const out = modifyLayout(layout, { grid: 8, sizes: [{ width: 2, height: 1 }] });
  const b = out.boxes[0];
  assert.equal(b.x, 0);
  assert.equal(b.w / b.h, 2);
  assert.ok(b.y + b.h <= 300);
});

test('layout helpers keep boxes in canvas', () => {
  const l = defaultLayout({ width: 1024, height: 1024 }, [{ width: 100, height: 200 }, { width: 300, height: 100 }]);
  assert.equal(l.boxes.length, 2);
  const r = refitLayout(l, { width: 1280, height: 720 }, [{ width: 100, height: 200 }, { width: 300, height: 100 }]);
  for (const b of r.boxes) assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1280 && b.y + b.h <= 720);
});

test('P2 tool translate: proxies are re-rooted at their layout boxes', () => {
  const layout = { canvas: { width: 100, height: 100 }, boxes: [{ product: 0, x: 10, y: 20, w: 30, h: 40 }] };
  const [frag] = translatePlacements(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 5 5"><rect width="5" height="5"/></svg>'], layout);
  assert.match(frag, /x="10" y="20" width="30" height="40" viewBox="0 0 5 5"/);
  assert.match(frag, /<rect width="5" height="5"\/>/);
});

test('compose prompt contains the brief and spec', () => {
  const spec = validateSpec({ scene: 'A table', background: 'wall', lighting: 'soft', palette: ['#ffffff', 'red'], props: ['vase'], composition: 'centered', avoid: [] });
  assert.deepEqual(spec.palette, ['#ffffff']);
  const p = composeGeneratePrompt('kitchen', 'pastel', spec);
  assert.match(p, /kitchen/);
  assert.match(p, /Props: vase/);
});

test('SVG sanitising removes scripts and external refs and fixes the canvas', () => {
  const svg = sanitizeSvg('text <svg viewBox="0 0 10 10"><script>x</script><rect onclick="x" width="10" height="10" fill="url(#g)"/><image href="http://evil/x.png"/></svg> tail', { width: 100, height: 50 });
  assert.doesNotMatch(svg, /script|onclick|evil/);
  assert.match(svg, /fill="url\(#g\)"/);
  assert.match(svg, /viewBox="0 0 100 50"/);
  assert.throws(() => sanitizeSvg('no svg here', { width: 1, height: 1 }));
});

test('model_5 layers: partition is enforced, products go between back and front', () => {
  const scene = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><rect id="a"/><rect id="b"/><circle id="c"/></svg>';
  assert.equal(splitElements(scene).elements.length, 3);
  const layers = buildLayers(scene, [{ name: 'front', depth: 'foreground', elements: [2, 2, 99] }, { name: 'floor', depth: 'background', elements: [1] }]);
  assert.deepEqual(layers.map((l) => l.name), ['unassigned', 'floor', 'front']);
  const comp = composeComposite({ layers, cutouts: [{ dataUrl: 'data:image/png;base64,AA' }], layout: { canvas: { width: 10, height: 10 }, boxes: [{ product: 0, x: 1, y: 1, w: 2, h: 2 }] } });
  assert.ok(comp.indexOf('id="b"') < comp.indexOf('data-layer="products"'));
  assert.ok(comp.indexOf('data-layer="products"') < comp.indexOf('id="c"'));
  assert.match(comp, /<linearGradient id="g"/);
});

test('model_4 region patch is clipped to the selection', () => {
  const scene = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100"/></svg>';
  const out = applyRegionPatch(scene, '<svg><circle cx="50" cy="50" r="10"/></svg>', { x: 40, y: 40, w: 20, h: 20 }, { width: 100, height: 100 });
  assert.match(out, /<clipPath id="region-[a-z0-9]+"><rect x="40" y="40" width="20" height="20"\/><\/clipPath>/);
  assert.match(out, /clip-path="url\(#region-/);
});

test('P7 record round trip and layout guide', () => {
  const layout = { canvas: { width: 10, height: 10 }, boxes: [{ product: 0, x: 1, y: 1, w: 2, h: 2 }] };
  const rec = composeRecord({ composite: '<svg/>', scene: '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>', layers: [], cutouts: [], layout, prompt: 'p', spec: {}, subject: 's', style: '' });
  const { scene, layout: l2 } = extractRecord(rec);
  assert.deepEqual(l2, layout);
  const guide = composeLayoutGuide(scene, l2);
  assert.match(guide, /<rect\/>/);
  assert.match(guide, />1<\/text>/);
});
