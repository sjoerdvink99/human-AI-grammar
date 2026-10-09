import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extract, translateDiagrams, evaluateAnnotations, applyCorrections, filterBySaliency, matchGraphElement,
  matchTextSpan, collapseLeaves, trimEntity, mergeEntities, composeMergedDiagram, paragraphNodes,
  translateOutline, splitParagraphs, splitSentences, maxEntityNumber,
} from '../shared/annotation.js';

const AP = [
  '[[Photosynthesis|e1]] [[takes place in|e1->e2|high]] the [[chloroplasts|e2]]. It [[produces|e1->e3|high]] [[glucose|e3]] and [[releases|e1->e4|low]] [[oxygen|e4]].',
  'The [[glucose|e3]] [[fuels|e3->e5|high]] [[cellular respiration|e5]].',
];

test('extract gives plain text, entities with offsets, relationships', () => {
  const ex = extract(AP);
  assert.equal(ex.paragraphs[0], 'Photosynthesis takes place in the chloroplasts. It produces glucose and releases oxygen.');
  assert.equal(ex.entities.length, 6);
  const e = ex.entities[1];
  assert.equal(ex.paragraphs[0].slice(e.start, e.end), 'chloroplasts');
  assert.deepEqual(ex.relationships.map((r) => [r.source, r.target, r.saliency]), [['e1', 'e2', 'high'], ['e1', 'e3', 'high'], ['e1', 'e4', 'low'], ['e3', 'e5', 'high']]);
});

test('translateDiagrams builds one graph per paragraph and saliency filter drops low edges', () => {
  const ex = extract(AP);
  const d = translateDiagrams(ex);
  assert.equal(d.length, 2);
  assert.equal(d[0].nodes.length, 4);
  assert.equal(d[0].edges.length, 3);
  const f = translateDiagrams(ex, { relationships: filterBySaliency(ex.relationships, 'salient'), onlyConnected: true });
  assert.equal(f[0].edges.length, 2);
  assert.ok(!f[0].nodes.some((n) => n.id === 'e4'));
});

test('evaluate finds errors and applyCorrections fixes them', () => {
  const bad = ['[[Water|e1]] [[becomes|e1->e9|high]] ice. [[Ice|e2]] [[floats|e2-e1]] on top.'];
  const errs = evaluateAnnotations(bad);
  assert.equal(errs.length, 2);
  assert.match(errs[0].problems[0], /e9/);
  const fixed = applyCorrections(bad, [
    { p: 0, sentence: errs[0].sentence, corrected: '[[Water|e1]] [[becomes|e1->e2|high]] [[ice|e2]].' },
    { p: 0, sentence: errs[1].sentence, corrected: '[[Ice|e2]] [[floats on|e2->e1|low]] water.' },
  ]);
  assert.deepEqual(evaluateAnnotations(fixed), []);
  assert.deepEqual(evaluateAnnotations(AP), []);
});

test('splitSentences does not split inside tags', () => {
  assert.deepEqual(splitSentences('A [[b. c|e1]] d. E f.'), ['A [[b. c|e1]] d.', 'E f.']);
});

test('match graph element and text span', () => {
  const ex = extract(AP);
  const m = matchGraphElement(ex, { kind: 'node', id: 'e3' });
  assert.equal(m.spans.length, 2);
  const r = matchGraphElement(ex, { kind: 'edge', id: 'r1' });
  assert.ok(r.elements.has('n:e1') && r.elements.has('n:e2'));
  const start = ex.paragraphs[0].indexOf('glucose');
  const t = matchTextSpan(ex, { p: 0, start: start + 1, end: start + 1 });
  assert.deepEqual([...t.elements], ['n:e3']);
});

test('collapse leaves around a node', () => {
  const ex = extract(AP);
  const d = translateDiagrams(ex);
  const c = collapseLeaves(ex, d[0], 'e1');
  assert.deepEqual([...c.leaves].sort(), ['e2', 'e3', 'e4']);
  assert.ok(c.spans.length >= 3);
});

test('trim and merge rewrite annotations', () => {
  const t = trimEntity(AP, 'e1');
  assert.equal(extract(t).relationships.length, 1);
  assert.ok(!extract(t).entities.some((e) => e.id === 'e1'));
  const m = mergeEntities(AP, 'e4', 'e3');
  const ex = extract(m);
  assert.ok(!ex.entities.some((e) => e.id === 'e4'));
  assert.equal(ex.relationships.filter((r) => r.target === 'e3').length, 2);
});

test('merged diagram joins nodes across paragraphs and respects hidden', () => {
  const d = translateDiagrams(extract(AP));
  const m = composeMergedDiagram(d);
  assert.equal(m.nodes.length, 5);
  assert.deepEqual(m.nodes.find((n) => n.id === 'e3').paragraphs, [0, 1]);
  assert.equal(composeMergedDiagram(d, new Set([1])).nodes.length, 4);
  assert.ok(paragraphNodes(m, 1).has('n:e5'));
});

test('outline translate and helpers', () => {
  assert.equal(translateOutline('- **A**\n  - b\n- C'), '• A\n  • b\n• C');
  assert.deepEqual(splitParagraphs('```\none\n\ntwo\nlines\n```'), ['one', 'two lines']);
  assert.equal(maxEntityNumber(AP), 5);
});
