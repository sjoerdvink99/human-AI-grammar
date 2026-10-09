import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { paletteOfColor, paletteOfImage, tool1Match, tool2Select, tool3Compose, warpParams, completePose } from '../server/tools.js';
import { garmentSvg, personSvg } from '../server/assets.js';
import { extractJson } from '../server/model.js';

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

test('palette classification of seed colours', () => {
  const expect = {
    warm: ['#b5502b', '#c99a2e', '#c0674a', '#e07a5f'],
    cool: ['#23395b', '#2a7f7f', '#9b8fc9', '#5b6f8f'],
    neutral: ['#d9cdb6', '#8a8a8a', '#222222', '#efe6d2'],
    bright: ['#ff2e93', '#9be22d', '#1e6bff', '#ffd400'],
  };
  for (const [pal, cols] of Object.entries(expect)) for (const c of cols) assert.equal(paletteOfColor(hex(c)), pal, c);
});

test('palette of a rendered plain garment', async () => {
  const buf = await sharp(Buffer.from(garmentSvg({ category: 'top', base: '#2a7f7f', accent: '#000', pattern: 'plain' }))).png().toBuffer();
  assert.equal(await paletteOfImage(buf), 'cool');
});

test('tool_1 match prefers category+palette, then least used', () => {
  const r5 = [
    { id: 'a', category: 'top', palette: 'warm' },
    { id: 'b', category: 'top', palette: 'cool' },
    { id: 'c', category: 'top', palette: 'cool' },
    { id: 'd', category: 'dress', palette: 'cool' },
  ];
  assert.equal(tool1Match('top', 'cool', r5).item.id, 'b');
  assert.equal(tool1Match('top', 'cool', r5, { b: 1 }).item.id, 'c');
  const fallback = tool1Match('dress', 'warm', r5);
  assert.equal(fallback.item.id, 'd');
  assert.equal(fallback.exactPalette, false);
  assert.throws(() => tool1Match('bottom', 'warm', r5));
});

test('completePose falls back to torso box', () => {
  const k = completePose({}, { torso: [0.3, 0.2, 0.7, 0.5], left_leg: [0.3, 0.5, 0.45, 0.9], right_leg: [0.55, 0.5, 0.7, 0.9] });
  assert.ok(k.left_shoulder && k.right_hip && k.left_ankle);
  assert.throws(() => completePose({}, {}));
});

const TSHIRT = { left_anchor: [0.275, 80 / 480], right_anchor: [0.725, 80 / 480], left_hem: [0.3, 0.875], right_hem: [0.7, 0.875] };
const TSHIRT_POLY = [[170, 60], [230, 60], [290, 80], [350, 150], [312, 182], [280, 150], [280, 420], [120, 420], [120, 150], [88, 182], [50, 150], [110, 80]].map(([x, y]) => [x / 400, y / 480]);
const POSE = {
  neck: [0.5, 135 / 640], left_shoulder: [0.375, 0.25], right_shoulder: [0.625, 0.25], left_hip: [0.43, 330 / 640], right_hip: [0.57, 330 / 640],
  left_knee: [0.415, 455 / 640], right_knee: [0.585, 455 / 640], left_ankle: [0.415, 575 / 640], right_ankle: [0.585, 575 / 640],
};
const PARTS = { head: [0.4, 0.05, 0.6, 0.2], torso: [0.35, 0.2, 0.65, 0.53], left_arm: [0.23, 0.22, 0.4, 0.6], right_arm: [0.6, 0.22, 0.77, 0.6], left_leg: [0.37, 0.5, 0.48, 0.92], right_leg: [0.52, 0.5, 0.63, 0.92] };

test('tool_2 select + tool_3 compose produce a try-on image', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sx-'));
  const r9Path = path.join(dir, 'g.png'), r3Path = path.join(dir, 'p.png');
  await sharp(Buffer.from(garmentSvg({ category: 'top', base: '#ff2e93', accent: '#ffd400', pattern: 'stripes' }))).png().toFile(r9Path);
  await sharp(Buffer.from(personSvg())).png().toFile(r3Path);
  const { r14, r15 } = tool2Select({ category: 'top', r9Size: [400, 480], r3Size: [400, 640], r10: TSHIRT, r11: { polygon: TSHIRT_POLY }, r12: POSE, r13: PARTS });
  const w = warpParams(r14, r15);
  assert.ok(Math.abs(w.angle) < 1);
  assert.ok(w.sx > 0.3 && w.sx < 1.5, 'sx ' + w.sx);
  const buf = await tool3Compose({ r3Path, r9Path, r14, r15 });
  const meta = await sharp(buf).metadata();
  assert.equal(meta.width, 400);
  assert.equal(meta.height, 640);
  // a chest pixel should now be garment-coloured (pink or yellow), not the grey suit
  const { data } = await sharp(buf).extract({ left: 200, top: 230, width: 1, height: 1 }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] > 200 && data[2] < 180, 'chest pixel ' + [...data]);
  fs.writeFileSync(path.join(os.tmpdir(), 'sx-tryon-top.png'), buf);
  for (const cat of ['dress', 'bottom', 'outerwear']) {
    const s = tool2Select({ category: cat, r9Size: [400, 480], r3Size: [400, 640], r10: TSHIRT, r11: { polygon: TSHIRT_POLY }, r12: POSE, r13: PARTS });
    await tool3Compose({ r3Path, r9Path, ...s });
  }
});

test('extractJson tolerates fences and prose', () => {
  assert.deepEqual(extractJson('Here:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('{"a":{"b":2}} done'), { a: { b: 2 } });
  assert.throws(() => extractJson('nothing'));
});
