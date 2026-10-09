import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as T from '../public/lib/tools.js';

const nb = JSON.parse(readFileSync(new URL('../samples/coffee_sales.ipynb', import.meta.url)));

test('extractCells: r1 → r2 with defines/uses and outputs', () => {
  const cells = T.extractCells(nb);
  assert.equal(cells.length, 13);
  const c2 = cells.find((c) => c.id === 'c2');
  assert.deepEqual(c2.defines.sort(), ['sales', 'weather']);
  assert.ok(c2.uses.includes('pd'));
  assert.equal(cells.find((c) => c.id === 'c4').outputs[0].kind, 'image');
  assert.equal(cells.find((c) => c.id === 'c1').defines.includes('LinearRegression'), true);
  assert.throws(() => T.extractCells({}), /Not a Jupyter notebook/);
});

test('stripPython ignores names inside strings and comments', () => {
  const { uses } = T.extractCells({ cells: [{ cell_type: 'code', source: "x = 'weather data' # sales\n" }] })[0];
  assert.ok(!uses.includes('weather'));
  assert.ok(!uses.includes('sales'));
});

test('matchDependencies: r2 → r3 data and describes edges', () => {
  const g = T.matchDependencies(T.extractCells(nb));
  const e = g.edges.find((x) => x.source === 'c2' && x.target === 'c3');
  assert.ok(e && e.vars.includes('sales'));
  assert.ok(g.edges.some((x) => x.kind === 'describes' && x.source === 'm3' && x.target === 'c4'));
  assert.ok(g.edges.some((x) => x.source === 'c6' && x.target === 'c7' && x.vars.includes('daily')));
  // c3 redefines sales, so c4 depends on c3 not c2
  assert.ok(g.edges.some((x) => x.source === 'c3' && x.target === 'c4'));
  assert.deepEqual(T.ancestors(g, 'c5').sort(), ['c1', 'c2', 'c3', 'c4']);
});

test('process 2 tool chain composes a deck', () => {
  const cells = T.extractCells(nb);
  const graph = T.matchDependencies(cells);
  const spec = T.validateSpec({ slideCount: 3, detail: 'brief' });
  const sel = { cellIds: ['m3', 'c4', 'c5', 'c7', 'c8'] };
  const { codeCells, markdownCells, outputs } = T.extractSelected(cells, sel);
  assert.equal(codeCells.length, 4);
  assert.equal(markdownCells.length, 1);
  const ctx = T.matchContexts(codeCells, markdownCells, graph, cells);
  assert.match(ctx.find((c) => c.cellId === 'c7').text, /iced drinks/);
  assert.match(T.extractNotebookContext(cells, markdownCells), /Coffee Shop Sales 2025/);
  const storyline = T.validateStoryline({ title: 'T', sections: [
    { heading: 'A', cellIds: ['c4', 'bogus'] }, { heading: 'B', cellIds: ['c7', 'c4'] }, { heading: 'C', cellIds: ['c8'] },
  ] }, codeCells, spec);
  assert.equal(storyline.sections.length, 2, 'capped to slideCount-1');
  assert.deepEqual(storyline.sections.flatMap((s) => s.cellIds).sort(), ['c4', 'c5', 'c7', 'c8']);
  const narrative = T.validateNarrative({ slides: [{ heading: 'A', bullets: ['1', '2', '3', '4', '5'] }] }, storyline, spec);
  assert.equal(narrative.slides[0].bullets.length, 3);
  assert.equal(narrative.slides[1].heading, 'B');
  const slideTexts = T.composeSlideTexts(storyline, narrative);
  const snippets = T.composeSnippets(codeCells, slideTexts);
  assert.equal(snippets.length, 2);
  const expl = T.validateExplanations({ explanations: [{ slideId: 's2', text: 'two' }] }, snippets);
  assert.equal(expl.find((e) => e.slideId === 's2').text, 'two');
  const labels = T.assignLayouts(slideTexts, snippets, outputs);
  assert.deepEqual(labels.map((l) => l.label), ['title', 'code-figure', 'code-figure']);
  const deck = T.translateDeck(T.composeDeckGraph(slideTexts, snippets, expl, outputs, labels));
  assert.equal(deck.slides.length, 3);
  assert.ok(deck.slides[1].elements.some((e) => e.kind === 'figure'));

  // process 5: modify the notebook and sync the deck
  const codeEl = deck.slides[2].elements.find((e) => e.kind === 'code');
  const idx = cells.find((c) => c.id === 'c7').index;
  const nb2 = T.updateNotebookCell(nb, idx, 'model = Ridge(alpha=1.0)\nmodel.fit(X, y)');
  const { deck: synced, changes } = T.syncDeck(deck, T.extractCells(nb2), sel);
  assert.equal(changes.length, 1);
  const newCode = synced.slides[2].elements.find((e) => e.id === codeEl.id);
  assert.match(newCode.content, /Ridge/);
  assert.equal(newCode.updated, true);
  assert.ok(synced.slides[2].elements.find((e) => e.kind === 'explanation').stale);
  assert.equal(synced.slides[1], deck.slides[1], 'untouched slides are carried forward unchanged');
});

test('translateTemplate: r22 → r23', () => {
  const s = T.translateTemplate('two-column', 3);
  assert.equal(s.elements.length, 3);
  assert.throws(() => T.translateTemplate('nope'));
});

test('parseJsonReply handles fences and prose', () => {
  assert.deepEqual(T.parseJsonReply('```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(T.parseJsonReply('Here: {"a":2} done'), { a: 2 });
});

test('runProcess2 end to end with the mock model', async () => {
  process.env.MOCK_MODEL = '1';
  const { runProcess2 } = await import('../src/process2.js');
  const events = [];
  const out = await runProcess2({ notebook: nb, selection: { cellIds: ['c2', 'c3', 'c4', 'c7', 'c8'] }, spec: { slideCount: 5 } }, (e) => events.push(e));
  assert.equal(out.deck.slides.length, 3);
  assert.ok(events.some((e) => e.step?.startsWith('model_3') && e.status === 'done'));
  delete process.env.MOCK_MODEL;
});
