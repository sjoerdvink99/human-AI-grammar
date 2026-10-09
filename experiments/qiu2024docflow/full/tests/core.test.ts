import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toVerbatimSpan, nameCategories } from '../server/categorize';
import { cluster, kmeans } from '../server/cluster';
import { FlatIndex } from '../server/vectorIndex';
import { vectorize, dot } from '../server/vectorize';
import { parseCorpus } from '../server/corpus';
import { validatePipeline } from '../server/pipelines';
import { applyThreshold, inPolygon, lexicalMatch, outputOf, topoOrder, type Graph } from '../src/pipeline';
import { composeFlow, NOT_INCLUDED } from '../src/flow';
import { DEFAULT_SETTINGS, type PNode } from '../src/types';

test('extractive answers are verbatim spans of the document', () => {
  const doc = 'Masks reduced household   transmission by 40%. Ventilation also helped.';
  assert.equal(toVerbatimSpan(doc, 'household transmission'), 'household transmission');
  assert.equal(toVerbatimSpan(doc, 'better ventilation helped'), 'Ventilation also helped.');
  assert.equal(toVerbatimSpan(doc, 'quantum chromodynamics'), '');
  assert.equal(toVerbatimSpan(doc, ''), '');
});

test('vectorize + FlatIndex rank similar text first', () => {
  const idx = new FlatIndex();
  idx.add('a', vectorize('aerosol transmission of covid-19', [['airborne transmission', 1]]));
  idx.add('b', vectorize('metformin in type 2 diabetes', [['glycemic control', 1]]));
  const r = idx.search(vectorize('how is covid-19 transmitted through aerosol?', [['airborne transmission', 1]]));
  assert.equal(r[0].id, 'a');
  assert.ok(r[0].score > r[1].score);
  const v = vectorize('alpha beta gamma', []);
  assert.ok(Math.abs(dot(v, v) - 1) < 1e-5);
});

test('k-means separates clear groups and auto-k picks 2', () => {
  const a = vectorize('aerosol airborne', []), b = vectorize('surface fomite', []);
  const vs = [a, a, a, b, b, b];
  const k2 = kmeans(vs, 2);
  assert.equal(new Set(k2.slice(0, 3)).size, 1);
  assert.notEqual(k2[0], k2[3]);
  assert.equal(Math.max(...cluster(vs, null)) + 1, 2);
});

test('category names come from frequent answer words', () => {
  const names = nameCategories('What is the route of transmission?', { d1: 'aerosol droplets', d2: 'fine aerosol', d3: 'contaminated surfaces' }, { d1: 0, d2: 0, d3: 1 }, 2);
  assert.match(names[0], /aerosol/);
  assert.match(names[1], /contaminated|surfaces/);
});

test('corpus parsing assigns ids', () => {
  const c = parseCorpus('doc_id,title\nA,"x, y"\n,z\n', 't.csv');
  assert.deepEqual(c.rows.map((r) => r.__id), ['A', 'row2']);
  assert.equal(c.rows[0].title, 'x, y');
});

test('pipeline validation', () => {
  assert.throws(() => validatePipeline({ version: 2 }));
  assert.ok(validatePipeline({ version: 1, nodes: [], edges: [] }));
});

const mk = (id: string, type: PNode['type'], extra: Partial<PNode['data']> = {}): PNode => ({
  id, type, position: { x: 0, y: 0 },
  data: { label: id, settings: structuredClone(DEFAULT_SETTINGS[type!]), run: { status: 'idle' }, ...extra },
});

test('pipeline outputs: threshold, category selection, flow', () => {
  const corpus = parseCorpus('doc_id,title\nA,aerosol\nB,surface\nC,diabetes\n', 'c.csv');
  const explorer = mk('ex', 'explorer', { result: { mode: 'question', query: 'q?', candidateIds: ['A', 'B', 'C'], scores: [{ id: 'A', score: 0.9 }, { id: 'B', score: 0.6 }, { id: 'C', score: 0.1 }] } });
  explorer.data.settings.threshold = 0.5;
  const cat1 = mk('c1', 'categorizer', { result: { question: 'route?', candidateIds: ['A', 'B'], answers: { A: 'aerosol', B: 'surface' }, memberships: { A: 0, B: 1 }, names: ['aerosol', 'surface'] } });
  cat1.data.settings.chosen = [0];
  const ex2 = mk('ex2', 'explorer');
  const cat2 = mk('c2', 'categorizer', { result: { question: 'size?', candidateIds: ['A'], answers: { A: 'fine' }, memberships: { A: 0 }, names: ['fine'] } });
  const g: Graph = {
    corpus,
    nodes: [mk('co', 'corpus'), mk('en', 'encoder', { embeddingId: 'E' }), explorer, cat1, ex2, cat2],
    edges: [['co', 'en'], ['en', 'ex'], ['ex', 'c1'], ['c1', 'ex2'], ['ex2', 'c2']].map(([s, t]) => ({ id: s + t, source: s, target: t })),
  };
  assert.deepEqual(outputOf(g, 'ex')!.ids, ['A', 'B']);
  assert.deepEqual(outputOf(g, 'c1')!.ids, ['A']);
  assert.deepEqual(topoOrder(g), ['co', 'en', 'ex', 'c1', 'ex2', 'c2']);
  const flow = composeFlow(g, 'c1', 'c2');
  assert.ok(!('error' in flow));
  if (!('error' in flow)) {
    assert.equal(flow.stages.length, 2);
    const toNot = flow.links.find((l) => l.target === `1|${NOT_INCLUDED}`);
    assert.deepEqual(toNot?.docs, ['B']);
  }
  assert.deepEqual(applyThreshold([{ id: 'x', score: 0.4 }], { ...DEFAULT_SETTINGS.explorer, threshold: 0.5 }), []);
  assert.deepEqual(lexicalMatch(corpus.rows, ['A', 'B', 'C'], 'SURF', ['title']), ['B']);
  assert.equal(inPolygon([0.5, 0.5], [[0, 0], [1, 0], [1, 1], [0, 1]]), true);
  assert.equal(inPolygon([2, 2], [[0, 0], [1, 0], [1, 1], [0, 1]]), false);
});
