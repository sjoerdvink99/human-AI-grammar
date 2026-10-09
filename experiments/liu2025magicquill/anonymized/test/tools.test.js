import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rasterizePolygons, enforcePoints, dilate, maskBox, toolTranslate, composite, surroundingFill } from '../public/tools.js';
import { sanitizeSvg, validateEditRequest, validatePoints } from '../server/schemas.js';

const W = 40, H = 30;
const square = [[[10, 10], [20, 10], [20, 20], [10, 20]]];
const count = (m) => m.reduce((a, b) => a + b, 0);

test('rasterizePolygons fills a square', () => {
  const m = rasterizePolygons(square, W, H);
  assert.equal(count(m), 100);
  assert.equal(m[15 * W + 15], 1);
  assert.equal(m[5 * W + 5], 0);
});

test('enforcePoints repairs uncovered include points and carves exclude points', () => {
  const m = rasterizePolygons(square, W, H);
  const { mask, repaired } = enforcePoints(m, [{ x: 30, y: 25, positive: true }, { x: 15, y: 15, positive: false }], W, H, 2);
  assert.equal(repaired, 2);
  assert.equal(mask[25 * W + 30], 1);
  assert.equal(mask[15 * W + 15], 0);
});

test('dilate grows and maskBox pads', () => {
  const m = dilate(rasterizePolygons(square, W, H), W, H, 2);
  assert.deepEqual(maskBox(m, W, H), { x: 8, y: 8, w: 14, h: 14 });
  assert.deepEqual(maskBox(m, W, H, 3), { x: 5, y: 5, w: 20, h: 20 });
  assert.equal(maskBox(new Uint8Array(W * H), W, H), null);
});

test('toolTranslate produces r6, r7, r8', () => {
  const rgba = new Uint8ClampedArray(W * H * 4).fill(255);
  const { r6, r7, r8 } = toolTranslate(rgba, rasterizePolygons(square, W, H), W, H, 1);
  assert.equal(count(r7), 144);
  assert.equal(r6[(15 * W + 15) * 4], 128);
  assert.equal(r6[0], 255);
  assert.ok(r8.w > 0 && r8.h > 0);
});

test('surroundingFill fills the hole from its border', () => {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) rgba.set([0, 200, 0, 255], i * 4);
  const m = rasterizePolygons(square, W, H);
  for (let i = 0; i < m.length; i++) if (m[i]) rgba.set([255, 0, 0, 255], i * 4);
  const out = surroundingFill(rgba, m, W, H);
  assert.deepEqual([...out.subarray((15 * W + 15) * 4, (15 * W + 15) * 4 + 3)], [0, 200, 0]);
});

test('composite only changes pixels in and around the mask', () => {
  const rgba = new Uint8ClampedArray(W * H * 4).fill(255);
  const r7 = rasterizePolygons(square, W, H);
  const box = { x: 5, y: 5, w: 20, h: 20 };
  const patch = new Uint8ClampedArray(box.w * box.h * 4);
  for (let i = 0; i < box.w * box.h; i++) patch.set([0, 0, 255, 255], i * 4);
  const out = composite(rgba, W, H, r7, box, 'original', patch, 1);
  assert.deepEqual([...out.subarray((15 * W + 15) * 4, (15 * W + 15) * 4 + 3)], [0, 0, 255]);
  assert.deepEqual([...out.subarray((6 * W + 6) * 4, (6 * W + 6) * 4 + 3)], [255, 255, 255]);
});

test('sanitizeSvg strips scripts and forces the viewBox', () => {
  const s = sanitizeSvg('text <svg width="5" viewBox="0 0 1 1"><script>x()</script><rect onclick="x" stroke-width="2"/><image href="http://e/x.png"/></svg> tail', 30, 20);
  assert.ok(s.startsWith('<svg width="30" height="20" viewBox="0 0 30 20"'));
  assert.ok(s.includes('xmlns="http://www.w3.org/2000/svg"'));
  assert.ok(!/script|onclick|http:\/\/e/.test(s));
  assert.ok(s.includes('stroke-width="2"'));
  assert.throws(() => sanitizeSvg('no svg here', 1, 1));
});

test('request and point validation', () => {
  assert.throws(() => validateEditRequest({ action: 'explode', change: 'x' }));
  assert.throws(() => validateEditRequest({ action: 'replace', change: '  ' }));
  assert.equal(validateEditRequest({ action: 'recolor', change: 'blue', dilation: 99 }).dilation, 40);
  assert.throws(() => validatePoints([{ x: 1, y: 1, positive: false }], 10, 10));
  assert.equal(validatePoints([{ x: 1, y: 1 }, { x: 50, y: 1 }], 10, 10).length, 1);
});
