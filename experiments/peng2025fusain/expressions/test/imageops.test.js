import test from 'node:test';
import assert from 'node:assert/strict';
import { makeImage, extractObject, extractTexture, extractPalette, colorControl, edgeControl, softEdgeControl, decompose, regionsToMask, crop } from '../public/js/imageops.js';

function twoTone() {
  // left half red, right half blue, 64x64
  const img = makeImage(64, 64);
  for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) img.data.set(x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * 64 + x) * 4);
  return img;
}

test('extractObject clips to polygon and crops to its bounds', () => {
  const o = extractObject(twoTone(), [[10, 10], [30, 10], [10, 30]]);
  assert.equal(o.width, 20);
  assert.equal(o.height, 20);
  assert.equal(o.data[(2 * 20 + 2) * 4 + 3], 255); // inside triangle
  assert.equal(o.data[(18 * 20 + 18) * 4 + 3], 0); // outside triangle
  assert.throws(() => extractObject(twoTone(), [[1, 1], [2, 2]]));
});

test('extractPalette finds both colours with their shares', () => {
  const p = extractPalette(twoTone(), 4);
  const hexes = p.map((c) => c.hex);
  assert.ok(hexes.includes('#ff0000') && hexes.includes('#0000ff'));
  assert.ok(Math.abs(p[0].share - 0.5) < 0.05);
});

test('extractTexture returns a mirrored tile twice the size', () => {
  const t = extractTexture(twoTone(), { x: 28, y: 0, w: 8, h: 8 });
  assert.equal(t.width, 16);
  assert.deepEqual([...t.data.subarray(0, 4)], [...t.data.subarray(15 * 4, 16 * 4)]);
});

test('controls: colour layout, edges at the boundary, soft edges', () => {
  const img = twoTone();
  const cc = colorControl(img, 32);
  assert.deepEqual([...cc.data.subarray(0, 3)], [255, 0, 0]);
  const e = edgeControl(img);
  const row = 32 * 64 * 4;
  let edgeCols = [];
  for (let x = 0; x < 64; x++) if (e.data[row + x * 4] === 255) edgeCols.push(x);
  assert.ok(edgeCols.length > 0 && edgeCols.every((x) => x >= 29 && x <= 34), `edges at ${edgeCols}`);
  const s = softEdgeControl(img);
  assert.ok(s.data[row + 32 * 4] > s.data[row + 5 * 4]);
  const d = decompose(img, { withImage: false, withSoftEdge: false });
  assert.deepEqual(Object.keys(d).sort(), ['color_control', 'edge_control']);
});

test('regionsToMask marks only the regions (also with negative sizes)', () => {
  const m = regionsToMask(10, 10, [{ x: 8, y: 8, w: -3, h: -3 }]);
  assert.equal(m.data[(6 * 10 + 6) * 4], 255);
  assert.equal(m.data[0], 0);
  assert.equal(crop(m, { x: 5, y: 5, w: 3, h: 3 }).data[0], 255);
});
