import test from 'node:test';
import assert from 'node:assert/strict';
import { kmeans, pca2, chunk, tokenize, hashingVector } from '../server/tools/text.js';
import { topKPassages, matchThemes, representatives } from '../server/tools/tool1_match.js';
import { layoutMap } from '../server/tools/tool2_layout.js';
import { decompose, composeTable } from '../server/tools/tool3_records.js';
import { pivotAndChart } from '../server/tools/tool4_chart.js';
import { parseAtom } from '../server/tools/tool5_search.js';
import { extractJson } from '../server/model1.js';

const vecs = [[1, 0, 0], [0.9, 0.1, 0], [0, 1, 0], [0.1, 0.9, 0], [0, 0, 1], [0, 0.1, 0.9]];

test('kmeans groups similar vectors and is deterministic', () => {
  const a = kmeans(vecs, 3).assign;
  assert.equal(a[0], a[1]); assert.equal(a[2], a[3]); assert.equal(a[4], a[5]);
  assert.equal(new Set(a).size, 3);
  assert.deepEqual(kmeans(vecs, 3).assign, a);
});

test('pca2 returns 2-D points in [-1,1]', () => {
  const p = pca2(vecs);
  assert.equal(p.length, 6);
  p.forEach(([x, y]) => { assert.ok(Math.abs(x) <= 1.0001); assert.ok(Math.abs(y) <= 1.0001); });
});

test('chunk splits long text', () => {
  const t = 'Sentence one is here. '.repeat(80);
  const c = chunk(t, 200);
  assert.ok(c.length > 3);
  c.forEach((x) => assert.ok(x.length <= 260));
});

test('tokenize drops stop words', () => assert.deepEqual(tokenize('The heat pumps'), ['heat', 'pump']));
test('hashingVector is unit length', () => assert.ok(Math.abs(Math.hypot(...hashingVector('heat pump energy')) - 1) < 1e-9));

test('topKPassages ranks by cosine', () => {
  const ps = vecs.map((_, i) => ({ passage_id: `p${i}` }));
  assert.deepEqual(topKPassages([0, 1, 0], ps, vecs, 2).map((p) => p.passage_id), ['p2', 'p3']);
});

test('matchThemes assigns docs lexically, unmatched to Other', () => {
  const docs = [{ id: 'a', title: 'Heat pumps', text: 'heating energy pumps' }, { id: 'b', title: 'Sleep', text: 'teen sleep mood' }, { id: 'c', title: 'x', text: 'zebra' }];
  const r = matchThemes(docs, ['a', 'b', 'c'], ['heating energy', 'sleep']);
  const by = Object.fromEntries(r.map((g) => [g.label, g.doc_ids]));
  assert.deepEqual(by['heating energy'], ['a']);
  assert.deepEqual(by.sleep, ['b']);
  assert.deepEqual(by.Other, ['c']);
});

test('representatives returns one entry per cluster', () => {
  const r = representatives(vecs.map((_, i) => `t${i}`), vecs, [0, 0, 1, 1, 2, 2], 1);
  assert.equal(r.length, 3);
  assert.equal(r[0].size, 2);
});

test('layoutMap places topics without overlap', () => {
  const docs = ['a', 'b', 'c', 'd'].map((id) => ({ id, title: id, text: id }));
  const topics = [{ label: 'Energy', summary: 'heat pumps solar', doc_ids: ['a', 'b'] }, { label: 'Health', summary: 'sleep mood', doc_ids: ['c'] }, { label: 'Transport', summary: 'bikes buses', doc_ids: ['d'] }];
  const m = layoutMap(topics, 'ov', docs);
  assert.equal(m.docs.length, 4);
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    const A = m.topics[i], B = m.topics[j];
    assert.ok(Math.hypot(A.x - B.x, A.y - B.y) >= A.r + B.r);
  }
});

test('decompose / compose / pivot produce consistent tables', () => {
  const recs = [{ id: '1', title: 'A', abstract: 'x', authors: ['p'], year: 2020, category: 'cs.CL', url: 'u' }, { id: '2', title: 'B', abstract: 'y', authors: ['q'], year: 2021, category: 'cs.LG', url: 'u' }];
  const { texts, metadata } = decompose(recs);
  assert.equal(texts[0], 'A. x');
  const t = composeTable(['L1', 'L1'], metadata);
  const { pivot, svg } = pivotAndChart(t);
  assert.deepEqual(pivot.rows[0], { label: 'L1', 2020: 1, 2021: 1, total: 2 });
  assert.ok(svg.startsWith('<svg'));
});

test('parseAtom reads arXiv entries', () => {
  const xml = `<feed><entry><id>http://arxiv.org/abs/1234.5678v1</id><published>2023-01-02T00:00:00Z</published><title>Test &amp; Title</title><summary>Abs</summary><author><name>Ann</name></author><arxiv:primary_category term="cs.CL"/></entry></feed>`;
  const [r] = parseAtom(xml);
  assert.equal(r.title, 'Test & Title'); assert.equal(r.year, 2023); assert.equal(r.category, 'cs.CL'); assert.deepEqual(r.authors, ['Ann']);
});

test('extractJson tolerates surrounding text', () => assert.deepEqual(extractJson('here: {"a":1} ok'), { a: 1 }));
