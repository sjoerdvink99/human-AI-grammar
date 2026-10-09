import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import type { QuestionGraph, View } from '../shared/types';
import { TILE, blank, maskChannel, pngToDataUrl, readPng, svgToPng } from './images';
import { validateGraph } from './process1';
import { clampSettings, compositeInMask } from './process2';
import { validateObject } from './process3';
import { composeMetaPrompts, scoreViews } from './tool1';
import { composeGrid, composeViews, decomposeGrid } from './tool2';

const graph: QuestionGraph = {
  viewpoint: 'front',
  questions: [
    { id: 'q1', question: 'Is there a mug?', dependsOn: [] },
    { id: 'q2', question: 'Is the mug red?', dependsOn: ['q1'] },
    { id: 'q3', question: 'Is there a handle?', dependsOn: ['q1'] },
    { id: 'q4', question: 'Is the handle on the right?', dependsOn: ['q3'] },
  ],
};

test('tool_1 evaluate: DSG invalidates children of failed parents', () => {
  const [s] = scoreViews([graph], [{ viewpoint: 'front', answers: { q1: 'yes', q2: 'yes', q3: 'no', q4: 'yes' } }]);
  assert.equal(s.score, 0.5);
  assert.deepEqual(s.passed, ['q1', 'q2']);
  assert.deepEqual(s.failed, ['q3']);
  assert.deepEqual(s.skipped, ['q4']);
});

test('tool_1 compose: meta prompts only for weak views', () => {
  const scores = scoreViews([graph], [{ viewpoint: 'front', answers: { q1: 'yes', q2: 'yes', q3: 'yes', q4: 'yes' } }]);
  assert.equal(composeMetaPrompts([{ viewpoint: 'front', prompt: 'A red mug' }], scores, [graph]).length, 0);
  const weak = scoreViews([graph], [{ viewpoint: 'front', answers: { q1: 'yes', q2: 'no', q3: 'yes', q4: 'yes' } }]);
  const meta = composeMetaPrompts([{ viewpoint: 'front', prompt: 'A red mug' }], weak, [graph]);
  assert.equal(meta.length, 1);
  assert.match(meta[0].text, /Is the mug red\?/);
});

test('validateGraph drops forward/unknown dependencies and duplicates', () => {
  const g = validateGraph('front', [
    { id: 'a', question: 'A?', dependsOn: ['b'] },
    { id: 'b', question: 'B?', dependsOn: ['a', 'zzz'] },
    { id: 'b', question: 'dup', dependsOn: [] },
  ]);
  assert.deepEqual(g.questions.map((q) => q.dependsOn), [[], ['a']]);
});

const tile = (rgb: [number, number, number]) => pngToDataUrl(PNG.sync.write(blank(TILE, TILE, 255, rgb)));

test('tool_2 compose/decompose round-trip and substitution', () => {
  const views: View[] = [
    { viewpoint: 'front', png: tile([255, 0, 0]) },
    { viewpoint: 'right', png: tile([0, 255, 0]) },
    { viewpoint: 'back', png: tile([0, 0, 255]) },
  ];
  const { imageGrid, gridMask, layout } = composeGrid(views, ['right', 'back'], {});
  const g = readPng(imageGrid);
  assert.equal(g.width, 2 * TILE);
  assert.equal(readPng(gridMask).data[0], 0);
  const cut = decomposeGrid(imageGrid, layout);
  assert.deepEqual(cut.map((v) => v.viewpoint), ['right', 'back']);
  assert.equal(readPng(Buffer.from(cut[1].png.split(',')[1], 'base64')).data[2], 255);
  const v2 = composeViews(views, [{ viewpoint: 'right', png: 'X' }]);
  assert.equal(v2[0].png, views[0].png);
  assert.equal(v2[1].png, 'X');
});

test('model_4 compositing never changes pixels outside the mask', () => {
  const base = blank(4, 1, 255, [10, 10, 10]);
  const over = blank(4, 1, 255, [200, 200, 200]);
  const mask = new Float32Array([0, 1, 0.5, 0]);
  const out = compositeInMask(base, over, mask, 1);
  assert.deepEqual([out.data[0], out.data[4], out.data[8], out.data[12]], [10, 200, 105, 10]);
});

test('svgToPng renders at tile size and mask channel reads white', () => {
  const png = readPng(svgToPng('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#fff"/></svg>', 64, 64));
  assert.equal(png.width, 64);
  assert.equal(maskChannel(png)[0], 1);
});

test('settings and object validation clamp values', () => {
  assert.deepEqual(clampSettings({ strength: 7, steps: 9, feather: -1 }), { strength: 1, steps: 3, feather: 0 });
  const o = validateObject({ name: 'x', primitives: [{ kind: 'box', name: 'b', position: [9, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], color: 'red', roughness: 2, metalness: 0 }] });
  assert.equal(o.primitives[0].position[0], 5);
  assert.equal(o.primitives[0].color, '#bbbbbb');
  assert.throws(() => validateObject({ name: 'x', primitives: [] }));
});
