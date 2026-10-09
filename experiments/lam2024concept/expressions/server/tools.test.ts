// Tests for the deterministic tool steps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { clusterVectors } from './cluster.ts';
import { assignMatches, judgmentsToScores } from './scoring.ts';
import { computePrevalence, defaultSlices, sliceDocIds } from './slices.ts';
import { composeConcepts, isVerbatim, poolBullets, selectInductionExamples } from './pipeline.ts';
import { guessColumns, loadSample, rowsToDocs } from './dataset.ts';
import type { Concept, Doc, Session } from './types.ts';

const docs: Doc[] = [
  { id: '1', text: 'Too hot, no shade', meta: { area: 'N' } },
  { id: '2', text: 'Need lights at night', meta: { area: 'S' } },
  { id: '3', text: 'More shade trees please', meta: { area: 'N' } },
];
const concept = (id: string, name: string): Concept => ({ id, name, prompt: '?', exampleIds: [], sourceBullets: [], source: 'induced', round: 1, version: 1 });

test('tool_2 assign clusters similar vectors together', () => {
  const m = clusterVectors([[1, 0], [0.99, 0.1], [0, 1], [0.1, 0.99]], { targetClusters: 2 });
  assert.equal(m[0], m[1]);
  assert.equal(m[2], m[3]);
  assert.notEqual(m[0], m[2]);
});

test('tool_1 translate + assign: judgments -> scores -> matches by threshold', () => {
  const scores = judgmentsToScores([
    { conceptId: 'c', docId: '1', answer: 'A', rationale: '', highlight: '' },
    { conceptId: 'c', docId: '2', answer: 'C', rationale: '', highlight: '' },
  ]);
  assert.deepEqual(scores, { c: { '1': 1, '2': 0.5 } });
  assert.deepEqual(assignMatches(scores, 0.75), { c: { '1': 1, '2': 0 } });
  assert.deepEqual(assignMatches(scores, 0.5), { c: { '1': 1, '2': 1 } });
});

test('tool_3 compose slices and prevalence', () => {
  const slices = defaultSlices(docs, ['area']);
  assert.deepEqual(slices.map((s) => s.id), ['all', 'meta:area=N', 'meta:area=S']);
  const matches = { c: { '1': 1, '2': 0, '3': 1 } as Record<string, 0 | 1> };
  const cells = computePrevalence([concept('c', 'Shade')], slices, docs, matches);
  assert.deepEqual(cells.map((c) => c.count), [2, 2, 0]);
  assert.deepEqual(sliceDocIds({ kind: 'text', contains: 'shade' }, docs, matches), ['1', '3']);
  assert.deepEqual(sliceDocIds({ kind: 'concept', conceptId: 'c', matched: false }, docs, matches), ['2']);
});

test('tool_1 compose dedupes concepts and pools bullets', () => {
  const out = composeConcepts([concept('a', 'Shade')], [concept('b', 'shade'), concept('c', 'Lighting')]);
  assert.deepEqual(out.map((c) => c.id), ['a', 'c']);
  assert.equal(poolBullets({ '1': ['x', 'y'], '2': ['z'] }).length, 3);
});

test('tool_1 select picks uncovered docs after round 1', () => {
  const s = { dataset: docs, concepts: [concept('c', 'Shade')], matches: { c: { '1': 1, '2': 0, '3': 1 } }, settings: { maxInductionExamples: 10, randomSeed: 1 } } as unknown as Session;
  assert.equal(selectInductionExamples(s, 1).length, 3);
  assert.deepEqual(selectInductionExamples(s, 2), ['2']);
});

test('quote validation requires verbatim text', () => {
  assert.ok(isVerbatim('no   shade', 'Too hot, no shade'));
  assert.ok(!isVerbatim('lots of shade', 'Too hot, no shade'));
});

test('sample dataset loads with guessed columns', () => {
  const s = loadSample();
  const g = guessColumns(s.columns, s.rows);
  assert.equal(g.textColumn, 'comment');
  assert.equal(g.idColumn, 'id');
  assert.deepEqual(g.sliceColumns, ['neighborhood', 'age_group']);
  assert.equal(rowsToDocs(s.rows, g).length, 48);
});
