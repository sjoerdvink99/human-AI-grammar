import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { outlineToUnits, insertTopic, composeSlides, reorderSlides, syncOutlineFromSlides, composeSlideFromCells, updateSlideFromCells } from '../public/tools.js';
import { parseNotebook } from '../server/notebook.js';
import { parseJsonLoose } from '../server/model.js';

const outline = () => [
  { id: 'a', title: 'Intro', children: [] },
  { id: 'b', title: 'Results', children: [{ id: 'b1', title: 'Model', children: [] }] },
];
const cells = parseNotebook(JSON.parse(fs.readFileSync(new URL('../public/sample.ipynb', import.meta.url))));

test('parseNotebook keeps code/markdown cells with charts and tables', () => {
  assert.ok(cells.length > 10);
  assert.ok(cells.some((c) => c.outputs.some((o) => o.image?.startsWith('data:image/png'))));
  assert.ok(cells.some((c) => c.outputs.some((o) => o.html?.startsWith('<table'))));
  cells.forEach((c, i) => assert.equal(c.index, i));
});

test('outlineToUnits carries parent context', () => {
  assert.deepEqual(outlineToUnits(outline()).map((u) => [u.id, u.path]), [['a', []], ['b', []], ['b1', ['Results']]]);
});

test('insertTopic inserts at the requested position', () => {
  const o = outline();
  insertTopic(o, { parentId: 'b', position: 0 }, 'Data');
  assert.equal(o[1].children[0].title, 'Data');
});

test('composeSlides only adds visuals above min relevance', () => {
  const chartCell = cells.find((c) => c.outputs.some((o) => o.image)).index;
  const units = outlineToUnits(outline());
  const s = composeSlides(units, [{ unitId: 'a', cells: [{ index: chartCell, score: 0.4 }] }, { unitId: 'b', cells: [{ index: chartCell, score: 0.9 }] }], [{ id: 'a', bullets: ['x'] }], cells, { minRelevance: 0.5, includeOutputs: true });
  assert.equal(s[0].visuals.length, 0);
  assert.equal(s[1].visuals.length, 1);
  assert.deepEqual(s[0].bullets, ['x']);
});

test('reorderSlides follows the outline and syncs titles', () => {
  const o = outline();
  const slides = [{ id: 'b1', title: 'old' }, { id: 'a', title: 'Intro' }];
  o[0].title = 'Welcome';
  assert.deepEqual(reorderSlides(o, slides).map((s) => s.id + ':' + s.title), ['a:Welcome', 'b1:Model']);
});

test('syncOutlineFromSlides title/move/remove', () => {
  const o = outline();
  syncOutlineFromSlides.title(o, 'a', 'Hello');
  assert.equal(o[0].title, 'Hello');
  syncOutlineFromSlides.move(o, 'a', 'b', 'after');
  assert.deepEqual(o.map((n) => n.id), ['b', 'a']);
  syncOutlineFromSlides.remove(o, 'b');
  assert.deepEqual(o.map((n) => n.id), ['b1', 'a']);
});

test('composeSlideFromCells titles from markdown heading', () => {
  const { outlineItem, slide } = composeSlideFromCells([0, 1], ['b'], cells, []);
  assert.equal(outlineItem.title, 'City Bike-Share Demand Analysis');
  assert.equal(slide.id, outlineItem.id);
});

test('updateSlideFromCells keeps the previous version', () => {
  const s = { id: 'a', bullets: ['old'], visuals: [], cells: [6], generatedFrom: [] };
  const u = updateSlideFromCells(s, ['new'], cells, { includeOutputs: true });
  assert.deepEqual(u.prev.bullets, ['old']);
  assert.equal(u.visuals.length, 1);
});

test('parseJsonLoose handles fences and prose', () => {
  assert.deepEqual(parseJsonLoose('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonLoose('Here: {"a":[1]} done'), { a: [1] });
});
