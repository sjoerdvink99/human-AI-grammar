// Tests for the deterministic tool steps (tool_1, tool_2) and output validation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { composeMetaPrompt, scoreAnswers, validateGraph, viewGeometry } from './pipeline1.ts';
import { composeGrid, mergeViews, splitGrid } from './pipeline2.ts';
import { validateObject3D } from './pipeline3.ts';
import { normaliseMask, renderPng, sanitizeSvg } from './svg.ts';
import { parseJson } from './model.ts';

const graph = validateGraph([
  { id: 'q1', question: 'Is there a mug?', category: 'entity', parents: [] },
  { id: 'q2', question: 'Is the mug red?', category: 'attribute', parents: ['q1'] },
  { id: 'q3', question: 'Is there a handle?', category: 'entity', parents: ['q1'] },
  { id: 'q4', question: 'Bad cycle?', category: 'weird', parents: ['q5'] },
]);

test('tool_1 evaluate applies dependency rule', () => {
  assert.equal(scoreAnswers(graph, ['yes', 'yes', 'yes', 'yes']), 1);
  // q1 fails, so q2 and q3 fail even though answered yes
  assert.equal(scoreAnswers(graph, ['no', 'yes', 'yes', 'yes']), 0.25);
  assert.deepEqual(graph.nodes[3].parents, []); // forward reference dropped
  assert.equal(graph.nodes[3].category, 'other');
});

test('tool_1 compose lists failed checks', () => {
  const v = { index: 0, azimuth: 0, label: 'front', svg: '' };
  const m = composeMetaPrompt(v, 'A red mug', 0.5, graph, ['yes', 'no', 'yes', 'no']);
  assert.match(m, /Is the mug red\?/);
  assert.match(m, /50%/);
});

test('view geometry', () => {
  assert.deepEqual(viewGeometry(4).map((g) => g.label), ['front', 'right side', 'back', 'left side']);
});

const svgA = sanitizeSvg(`<svg viewBox='0 0 100 100'><defs><linearGradient id='g'><stop offset='0' stop-color='red'/></linearGradient></defs><rect id='r' width='100' height='100' fill='url(#g)' onclick='x()'/><script>alert(1)</script></svg>`);

test('sanitizeSvg strips scripts and handlers', () => {
  assert.doesNotMatch(svgA, /script|onclick/);
  assert.match(svgA, /width="512"/);
  assert.throws(() => sanitizeSvg('hello'));
});

function maskPng(x0: number, y0: number, x1: number, y1: number): Buffer {
  const p = new PNG({ width: 512, height: 512 });
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) p.data[(y * 512 + x) * 4 + 3] = 255;
  return PNG.sync.write(p);
}

test('tool_2 compose/decompose/compose round-trip', () => {
  const views = [0, 1].map((i) => ({ index: i, azimuth: i * 180, label: String(i), svg: svgA }));
  const m = normaliseMask(maskPng(10, 20, 100, 200));
  assert.deepEqual(m.bbox, [10, 20, 99, 199]);
  const masks = [m, m].map((x) => ({ png: x.png, bbox: x.bbox! }));
  const grid = composeGrid(views, masks);
  assert.ok(grid.gridPng.length > 100 && grid.gridMaskPng.length > 100);
  assert.deepEqual(grid.boxes[1].gridBox, [522, 20, 611, 199]);
  const edited = splitGrid(grid.gridSvg, 2);
  assert.equal(edited.length, 2);
  const merged = mergeViews(views, [1], [edited[1]], [masks[1]]);
  assert.equal(merged[0], views[0]);
  assert.match(merged[1].svg, /mask="url\(#inpaint_mask\)"/);
  renderPng(merged[1].svg);
  assert.throws(() => splitGrid('<svg></svg>', 1));
});

test('object_3d validation', () => {
  const o = validateObject3D({ primitives: [{ type: 'box', position: [0, 0.5, 0], scale: [1, 1, 1], color: '#ff0000' }] });
  assert.deepEqual(o.primitives[0].rotation, [0, 0, 0]);
  assert.throws(() => validateObject3D({ primitives: [{ type: 'blob' }] }));
});

test('parseJson tolerates fences and prose', () => {
  assert.deepEqual(parseJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJson('Sure: {"a":[1]} done'), { a: [1] });
});
