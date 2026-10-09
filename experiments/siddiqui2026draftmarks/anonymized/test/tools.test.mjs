import test from 'node:test';
import assert from 'node:assert/strict';
import {
  splitSentences, coverage, extractProvenanceGraph, selectSubgraph, labelingItems, assignLabels,
  composeGraph, addNote, translateScene, hitTest, extractPrompts, extractSuggestions,
} from '../public/tools.js';

const rounds = [
  { id: 'a', prompt: 'Write about bees', suggestion: 'Urban bees pollinate rooftop gardens across the city. They are thriving.' },
  { id: 'b', prompt: 'Something unused', suggestion: 'Completely different words appear here about trains.' },
];
const doc = 'I love my city.\n\nUrban bees pollinate rooftop gardens across the city. Bees seem to be thriving lately in parks.';

test('splitSentences keeps paragraphs', () => {
  const s = splitSentences(doc);
  assert.equal(s.length, 3);
  assert.deepEqual(s.map(x => x.para), [0, 1, 1]);
});

test('coverage', () => {
  assert.equal(coverage('a b c d', 'a b c d e'), 1);
  assert.equal(coverage('x y z w', 'a b c d'), 0);
});

test('tool_1 extract builds provenance graph r4', () => {
  const r4 = extractProvenanceGraph(doc, rounds);
  const t = r4.nodes.filter(n => n.kind === 'sentence');
  assert.equal(t[0].origin, 'human');
  assert.equal(t[1].origin, 'ai');
  assert.ok(r4.links.some(l => l.kind === 'derived' && l.source === 's1' && l.target === 't2'));
});

test('P2 pipeline: select, assign, compose', () => {
  const r4 = extractProvenanceGraph(doc, rounds);
  const r6 = selectSubgraph(r4, 'reliance');
  assert.ok(!r6.nodes.some(n => n.id === 'p2'), 'unused round is not selected');
  const items = labelingItems(r6);
  assert.equal(items[1].linkedSuggestions.length, 1);
  const r8 = assignLabels(r6, 'reliance', [{ id: 't3', label: 'PARAPHRASED' }, { id: 't1', label: 'verbatim' }]);
  assert.equal(r8.find(x => x.id === 't1').label, 'independent'); // rule overrides model
  assert.equal(r8.find(x => x.id === 't2').label, 'verbatim');
  const r8b = assignLabels(selectSubgraph(r4, 'role'), 'role', [{ id: 't1', label: 'banana' }]);
  assert.equal(r8b[0].label, 'other');
  assert.equal(r8b[0].source, 'fallback');
  const r9 = composeGraph(r6, r8);
  assert.equal(r9.nodes.find(n => n.id === 't2').label, 'verbatim');
});

test('P3/P4/P5: brush, extract, modify, translate', () => {
  const r4 = extractProvenanceGraph(doc, rounds);
  const r6 = selectSubgraph(r4, 'role');
  const r9 = composeGraph(r6, assignLabels(r6, 'role', []));
  const scene = translateScene(r9, { width: 800 });
  const t2 = scene.nodes.find(n => n.id === 't2');
  const ids = hitTest(scene, { x: t2.x + 1, y: t2.y + 1, w: 0, h: 0 });
  assert.deepEqual(ids, ['t2']);
  assert.equal(extractPrompts(r9, ids)[0].text, 'Write about bees');
  assert.match(extractSuggestions(r9, ids)[0].text, /Urban bees/);
  assert.equal(extractPrompts(r9, ['t1']).length, 0);
  const r9b = addNote(r9, ids, 'check this');
  assert.equal(r9b.notes.length, 1);
  assert.equal(r9.notes.length, 0, 'r9_1 unchanged');
  const s2 = translateScene(r9b, { width: 800, overlay: { kind: 'prompts', highlight: ['t2'], callouts: [{ title: 'x', text: 'y' }] } });
  assert.equal(s2.nodes.find(n => n.id === 't2').notes, 1);
  assert.equal(s2.callouts.length, 1);
  // notes carried across recomposition when text unchanged
  const again = composeGraph(selectSubgraph(extractProvenanceGraph(doc + ' New one.', rounds), 'role'), [], r9b);
  assert.equal(again.notes.length, 1);
});
