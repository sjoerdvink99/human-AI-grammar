import { test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { decodeRGB, isClosed, maskBBox } from '../server/raster.js';
import { normalizeStrokes, normalizeSettings, buildEditConditions, buildSubtractConditions } from '../server/pipeline.js';
import { convEdges, validatePrompt, extractSvg, sanitizeSvg, extractJson, rasterizeSvg } from '../server/models.js';

const W = 120, H = 80;
async function fixture() {
  // left half dark, right half light: one strong vertical edge at x=60
  const raw = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.fill(x < 60 ? 40 : 220, (y * W + x) * 3, (y * W + x) * 3 + 3);
  const png = await sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer();
  return { png, image: await decodeRGB(png) };
}
const at = (buf, x, y) => buf[y * W + x];

test('model_2 conv edge detector finds the vertical edge', async () => {
  const { png } = await fixture();
  const e = await convEdges({ imagePng: png, width: W, height: H, threshold: 20 });
  const col = [...Array(W).keys()].filter((x) => at(e, x, 40) > 0);
  assert.ok(col.some((x) => x >= 58 && x <= 61), `edge columns ${col}`);
  assert.equal(at(e, 20, 40), 0);
});

test('normalizeStrokes validates and clamps', () => {
  const s = normalizeStrokes([{ type: 'add', width: 999, color: 'red', points: [[-5, 10], [500, 20]] }, { type: 'bogus', points: [[1, 1]] }], W, H);
  assert.equal(s.length, 1);
  assert.equal(s[0].width, 200);
  assert.equal(s[0].color, '#ffffff');
  assert.deepEqual(s[0].points, [[0, 10], [W, 20]]);
  assert.equal(normalizeStrokes([{ type: 'add', points: [[1, 1]] }], W, H, new Set(['subtract'])).length, 0);
});

test('normalizeSettings applies defaults and bounds', () => {
  assert.deepEqual(normalizeSettings({}), { strength: 0.7, maskPadding: 12, feather: 6, edgeThreshold: 40 });
  assert.equal(normalizeSettings({ strength: 5 }).strength, 1);
});

test('tool translate (process 1): add strokes appear in edge_condition, colour in color_condition, mask covers strokes', async () => {
  const { image, png } = await fixture();
  const edges = await convEdges({ imagePng: png, width: W, height: H, threshold: 20 });
  const strokes = normalizeStrokes([
    { type: 'add', width: 4, points: [[10, 10], [30, 10]] },
    { type: 'color', width: 10, color: '#00ff00', points: [[90, 60], [100, 60]] },
    { type: 'subtract', width: 10, points: [[60, 30], [60, 50]] },
  ], W, H);
  const c = await buildEditConditions({ image, strokes, settings: normalizeSettings({ maskPadding: 2, strength: 1 }), edges });
  assert.equal(at(c.raw.edgeCond, 20, 10), 255, 'add stroke drawn as edge');
  assert.equal(at(c.raw.edgeCond, 60, 40) + at(c.raw.edgeCond, 59, 40), 0, 'edges removed under subtract');
  assert.ok(at(c.raw.mask, 20, 10) > 127 && at(c.raw.mask, 95, 60) > 127 && at(c.raw.mask, 60, 40) > 127);
  assert.ok(at(c.raw.mask, 5, 70) < 128);
  const g = c.raw.colorCond[(60 * W + 95) * 3 + 1];
  assert.ok(g > 200, `colour stroke green channel ${g}`);
  assert.ok(c.png.mask.length > 0 && c.png.edgeCondition.length > 0);
});

test('tool translate (process 3): edges inside subtract mask removed, fill from surroundings', async () => {
  const { image, png } = await fixture();
  const edges = await convEdges({ imagePng: png, width: W, height: H, threshold: 20 });
  const strokes = normalizeStrokes([{ type: 'subtract', width: 12, points: [[20, 40], [30, 40]] }], W, H, new Set(['subtract']));
  const c = await buildSubtractConditions({ image, strokes, settings: normalizeSettings({ maskPadding: 0 }), edges });
  assert.ok(at(c.raw.mask, 25, 40) > 127);
  const v = c.raw.colorCond[(40 * W + 25) * 3];
  assert.ok(Math.abs(v - 40) < 25, `filled with dark surroundings, got ${v}`);
  assert.deepEqual(maskBBox(c.raw.mask, W, H, 0).top <= 34, true);
});

test('closed-stroke detection', () => {
  const circle = { width: 4, points: [...Array(20).keys()].map((i) => [50 + 20 * Math.cos(i / 19 * 2 * Math.PI), 50 + 20 * Math.sin(i / 19 * 2 * Math.PI)]) };
  assert.ok(isClosed(circle));
  assert.ok(!isClosed({ width: 4, points: [...Array(20).keys()].map((i) => [i * 5, 0]) }));
});

test('model output validation', async () => {
  assert.equal(validatePrompt('  "a red  barn" '), 'a red barn');
  assert.throws(() => validatePrompt(''));
  assert.deepEqual(extractJson('sure: {"prompt":"x y z"}'), { prompt: 'x y z' });
  const svg = extractSvg('here\n<svg width="10" height="10"><script>alert(1)</script><image href="http://x/y.png"/><rect width="10" height="10" fill="red" onload="x()"/></svg>\nok');
  const clean = sanitizeSvg(svg);
  assert.ok(!/script|<image|onload|http/.test(clean), clean);
  const png = await rasterizeSvg(clean, 10, 10);
  const { data } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  assert.equal(data[0], 255);
});
