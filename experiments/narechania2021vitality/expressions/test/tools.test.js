import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectVenues, extractAugment, cleanCorpus, extractKeywords, project } from '../pipeline/tools.js';
import { validateVector } from '../server/embeddings.js';
import { matchByVectors, centroid } from '../server/match.js';
import { parseJsonAnswer } from '../server/llm.js';
import { applyFilters, pointsInPolygon, summarize, exportSavedJson, emptyFilters } from '../public/js/logic.js';

const raw = [
  { key: 'a', title: 'Edge Bundling for Graphs', authors: ['A B'], year: 2020, venue: 'CHI', doi: 'd1' },
  { key: 'b', title: 'Edge bundling for graphs.', authors: ['A B'], year: 2020, venue: 'CHI', doi: 'd1' },
  { key: 'c', title: 'Query Optimizers', authors: ['C D'], year: 2019, venue: 'SIGMOD Conference', doi: 'd2' },
  { key: 'd', title: 'No Abstract', authors: ['E F'], year: 2018, venue: 'CHI', doi: 'd3' },
];
const abstracts = { d1: 'We present edge bundling for large graph layouts. Edge bundling reduces clutter in graph layouts.' };

test('process 1 tools: select, extract, modify', () => {
  const venue = selectVenues(raw);
  assert.equal(venue.length, 3);
  const aug = extractAugment(venue, abstracts);
  assert.ok(aug[0].keywords.length > 0);
  const corpus = cleanCorpus(aug);
  assert.equal(corpus.length, 1, 'dedupes titles and drops rows without abstracts');
  assert.equal(corpus[0].id, 'p0001');
  assert.ok(extractKeywords('Edge Bundling', abstracts.d1).includes('edge bundling'));
});

test('tool_4 projection is deterministic and in [0,1]', () => {
  const vecs = Array.from({ length: 20 }, (_, i) => [i % 2, (i % 5) / 5, i / 20]);
  const a = project(vecs), b = project(vecs);
  assert.deepEqual(a, b);
  for (const [x, y] of a) assert.ok(x >= 0 && x <= 1 && y >= 0 && y <= 1);
});

test('model output validation', () => {
  assert.equal(validateVector({ 0: 1, 2: 1 }, 3).length, 3);
  assert.throws(() => validateVector([1, 2], 3));
  assert.throws(() => validateVector({ 7: 1 }, 3));
  assert.deepEqual(parseJsonAnswer('```json\n{"a":1}\n```'), { a: 1 });
});

test('tool_6 match ranks by cosine and excludes seeds', () => {
  const corpus = [{ id: 's', v: [1, 0] }, { id: 'x', v: [0.9, 0.1] }, { id: 'y', v: [0, 1] }];
  const r = matchByVectors(corpus, p => p.v, centroid([[1, 0]]), { k: 2, exclude: new Set(['s']) });
  assert.deepEqual(r.map(x => x.paper.id), ['x', 'y']);
});

test('tool_5 select / match and tool_7 translate', () => {
  const papers = [
    { id: '1', title: 'Graph', abstract: 'nodes', authors: ['Ann'], keywords: ['graph'], venue: 'CHI', year: 2020, specterXY: [0.1, 0.1] },
    { id: '2', title: 'Maps', abstract: 'geo', authors: ['Bob'], keywords: ['maps'], venue: 'CHI', year: 2015, specterXY: [0.9, 0.9] },
  ];
  assert.deepEqual([...applyFilters(papers, { ...emptyFilters(), yearMin: 2018 })], ['1']);
  assert.deepEqual([...applyFilters(papers, { ...emptyFilters(), author: 'bo' })], ['2']);
  assert.deepEqual([...pointsInPolygon(papers, p => p.specterXY, [[0, 0], [0.5, 0], [0.5, 0.5], [0, 0.5]])], ['1']);
  assert.equal(summarize(papers).years.length, 2);
  const json = JSON.parse(exportSavedJson([{ paper: { ...papers[0], doi: '' }, score: 0.91234, embedding: 'specter', seeds: ['2'] }]));
  assert.equal(json[0].similarity.score, 0.9123);
});
