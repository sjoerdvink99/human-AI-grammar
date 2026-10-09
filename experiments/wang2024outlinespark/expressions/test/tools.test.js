import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from '../public/js/tools.js';
import { parseJsonReply } from '../server/llm.js';
import { cellsToText } from '../server/operations.js';

const nb = JSON.parse(fs.readFileSync(new URL('../samples/sales_analysis.ipynb', import.meta.url)));
const cells = T.parseNotebook(nb);

test('parseNotebook yields multimodal cells', () => {
  assert.equal(cells.length, 16);
  assert.equal(cells[0].type, 'markdown');
  assert.ok(cells.some((c) => c.outputs.some((o) => o.kind === 'image')));
  assert.ok(cells.some((c) => c.outputs.some((o) => o.kind === 'html')));
  assert.throws(() => T.parseNotebook({}));
});

test('cellsForModel strips image payloads; cellsToText marks them', () => {
  const m = T.cellsForModel(cells);
  assert.ok(m.every((c) => c.outputs.every((o) => o.kind !== 'image' || o.data === undefined)));
  assert.match(cellsToText(m), /\[output: image\/figure\]/);
});

test('composeNotebookOverview renders one row per cell with keywords', () => {
  const svg = T.composeNotebookOverview(cells, { c2: 'load orders' }, { selected: ['c2'] });
  assert.equal((svg.match(/data-cell-id=/g) || []).length, cells.length);
  assert.match(svg, /load orders/);
  assert.match(svg, /ov-row selected/);
});

function sampleOutline() {
  let o = T.emptyOutline();
  o = T.insertTopic(o, 'Intro', 'root');
  o = T.insertTopic(o, 'Results', 'root');
  const results = o.children[1].id;
  o = T.insertTopic(o, 'Revenue trend', results);
  o = T.insertTopic(o, 'Regions', results);
  return o;
}

test('insertTopic + translateOutlineToUnits: leaves become units with paths', () => {
  const units = T.translateOutlineToUnits(sampleOutline());
  assert.deepEqual(units.map((u) => u.path.join('>')), ['Intro', 'Results>Revenue trend', 'Results>Regions']);
});

test('composeSlides attaches figures from matched cells', () => {
  const o = sampleOutline();
  const units = T.translateOutlineToUnits(o);
  const fig = cells.find((c) => c.outputs.some((x) => x.kind === 'image'));
  const slides = T.composeSlides(units, { [units[1].unitId]: [{ cellId: fig.id, score: 0.9 }] }, { [units[1].unitId]: ['a', 'b'] }, cells);
  assert.equal(slides.length, 3);
  assert.equal(slides[1].figure.cellId, fig.id);
  assert.equal(slides[1].section, 'Results');
});

test('syncSlidesFromOutline follows renames, additions, deletions, order', () => {
  let o = sampleOutline();
  const slides = T.composeSlides(T.translateOutlineToUnits(o), {}, {}, cells);
  o = T.cloneOutline(o);
  o.children[0].title = 'Introduction';
  o.children[1].children.reverse();
  o.children[1].children.pop(); // remove "Revenue trend"
  o.children.push(T.newNode('Next steps'));
  const next = T.syncSlidesFromOutline(o, slides);
  assert.deepEqual(next.map((s) => s.title), ['Introduction', 'Regions', 'Next steps']);
  assert.equal(next[0].id, slides[0].id);
  assert.equal(next[2].stale, true);
});

test('syncOutlineFromSlides follows title edits, deletions and order', () => {
  const o = sampleOutline();
  let slides = T.composeSlides(T.translateOutlineToUnits(o), {}, {}, cells);
  slides = [slides[2], slides[1]].map((s, i) => (i === 0 ? { ...s, title: 'Regional split' } : s)); // delete Intro, swap, rename
  const next = T.syncOutlineFromSlides(o, slides);
  assert.equal(next.children.length, 1);
  assert.deepEqual(next.children[0].children.map((n) => n.title), ['Regional split', 'Revenue trend']);
});

test('composeSlideFromCells adds an outline item and a slide', () => {
  const r = T.composeSlideFromCells(T.emptyOutline(), [], ['c6', 'c7'], { title: 'Growth', bullets: ['x'] }, cells);
  assert.equal(r.outline.children[0].title, 'Growth');
  assert.equal(r.slides[0].outlineNodeId, r.outlineItem.id);
  assert.ok(r.slides[0].figure);
});

test('parseJsonReply tolerates fences and prose', () => {
  assert.deepEqual(parseJsonReply('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonReply('Here: ["x","y"] done'), ['x', 'y']);
});
