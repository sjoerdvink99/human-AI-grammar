import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBeamTree, composeGraph, emptyGraph, expandRanges, sampleRows, stateSequence, toCandidate, validateSequence } from '../shared/graph.ts';
import { graphToPython } from '../shared/codegen.ts';
import { parseCsv } from '../server/dataset.ts';

const vocab = ['name', 'food', 'area', 'other'];
const seg = (...states: string[]) => states.map((s) => ({ text: s + ' ', state: s }));

test('compose builds START→…→END path and unions', () => {
  let g = composeGraph(emptyGraph(), ['name', 'other', 'food']);
  assert.deepEqual(g.edges, [['START', 'name'], ['name', 'other'], ['other', 'food'], ['food', 'END']]);
  g = composeGraph(g, ['name', 'area']);
  assert.equal(g.edges.length, 6);
  assert.equal(g.nodes[g.nodes.length - 1], 'END');
});

test('validate enforces graph, vocabulary and prefix', () => {
  const g = composeGraph(emptyGraph(), ['name', 'food']);
  assert.deepEqual(validateSequence(['name', 'food'], vocab, g), []);
  assert.ok(validateSequence(['food', 'name'], vocab, g).length > 0);
  assert.ok(validateSequence(['price'], vocab).length > 0);
  assert.ok(validateSequence(['name', 'food'], vocab, null, ['food']).length > 0);
  assert.equal(toCandidate(seg('name', 'name', 'food'), vocab, g).valid, true);
});

test('beam tree merges shared prefixes', () => {
  const t = buildBeamTree([toCandidate(seg('name', 'food'), vocab), toCandidate(seg('name', 'area'), vocab)]);
  assert.equal(t.children.length, 1);
  assert.equal(t.children[0].children.length, 2);
  assert.deepEqual(t.children[0].children[1].path, ['name', 'area']);
});

test('ranges, sampling, csv, codegen', () => {
  const r = expandRanges({ name: ['a', 'b'], food: ['x', 'y', 'z'] }, ['name', 'food']);
  assert.equal(r.total, 6);
  assert.equal(sampleRows([{ a: '1' }, { a: '2' }, { a: '3' }], 2).length, 2);
  const d = parseCsv('name,food\n"A, B",x\nC,y\n');
  assert.deepEqual(d.rows[0], { name: 'A, B', food: 'x' });
  assert.equal(stateSequence(seg('a', 'a', 'b')).length, 2);
  assert.match(graphToPython(composeGraph(emptyGraph(), ['name'])), /"START": \["name"\]/);
});
