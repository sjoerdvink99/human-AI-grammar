import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { setProvider, extractJson } from '../server/llm.js';
import { parseCsv } from '../server/csv.js';
import { createState, setDataset, scoreTable } from '../server/state.js';
import * as P from '../server/pipeline.js';
import { cluster } from '../server/cluster.js';
import { embed } from '../server/embed.js';
import { makeSlices, composeMatrix, normalizeMatrix } from '../public/shared/matrix.js';

// Fake provider: answers each prompt type with schema-shaped JSON derived from the prompt.
function fakeProvider(prompt) {
  const ids = [...prompt.matchAll(/^\[(\w+)\] (.*)$/gm)].map((m) => ({ id: m[1], text: m[2] }));
  if (prompt.includes('copy up to')) {
    return Promise.resolve(JSON.stringify({ items: ids.map((d) => ({ id: d.id, quotes: [d.text.split('.')[0], 'NOT IN TEXT'] })) }));
  }
  if (prompt.includes('For each document, write')) {
    return Promise.resolve('```json\n' + JSON.stringify({ items: ids.map((d) => ({ id: d.id, bullets: [/late|wait|bunch/i.test(d.text) ? 'service is late and unreliable' : 'rider experience comment'] })) }) + '\n```');
  }
  if (prompt.includes('cluster of related bullet points')) {
    const late = prompt.includes('late and unreliable');
    return Promise.resolve(JSON.stringify({ concepts: [{ name: late ? 'Unreliable service' : 'Rider experience', prompt: late ? 'Does the text describe delays' : 'Does the text describe rider experience?', exampleIds: ['1'] }] }));
  }
  if (prompt.includes('Criterion:')) {
    return Promise.resolve(JSON.stringify({ items: ids.map((d) => ({ id: d.id, score: /late|wait/i.test(d.text) ? 0.8 : 0.1, rationale: 'r', highlight: 'late' })) }));
  }
  if (prompt.includes('Merge these')) return Promise.resolve('Sure: {"name":"Merged","prompt":"Does the text X?"}');
  if (prompt.includes('Split this')) return Promise.resolve(JSON.stringify({ concepts: [{ name: 'A', prompt: 'Does A?' }, { name: 'B', prompt: 'Does B?' }] }));
  return Promise.reject(new Error('unexpected prompt'));
}

function freshState() {
  const s = createState();
  setDataset(s, parseCsv(fs.readFileSync(new URL('../data/sample.csv', import.meta.url), 'utf8')));
  s.config.rounds = 2;
  return s;
}

test('csv parser handles quotes and commas', () => {
  const { columns, rows } = parseCsv('id,text\n1,"a, ""b"""\n2,c\n');
  assert.deepEqual(columns, ['id', 'text']);
  assert.equal(rows[0].text, 'a, "b"');
  assert.equal(rows.length, 2);
});

test('extractJson tolerates fences and prose', () => {
  assert.deepEqual(extractJson('here: ```json\n{"a":[1,"}"]}\n```'), { a: [1, '}'] });
  assert.deepEqual(extractJson('ok {"x":1} trailing'), { x: 1 });
});

test('clustering groups similar texts', async () => {
  const v = await embed(['bus late again', 'bus late every day', 'friendly driver helped', 'driver friendly and helpful']);
  const labels = cluster(v, { minSim: 0.1 });
  assert.equal(labels[0], labels[1]);
  assert.equal(labels[2], labels[3]);
});

test('P1+P2 induction loop produces concepts, scores, labels; quotes validated', async () => {
  setProvider(fakeProvider);
  const s = freshState();
  await P.runInduction(s);
  assert.ok(s.concepts.length >= 1);
  assert.ok(s.conceptsVersion >= 1);
  for (const quotes of Object.values(s.extracts)) assert.ok(!quotes.includes('NOT IN TEXT'));
  const unreliable = s.concepts.find((c) => c.name === 'Unreliable service');
  assert.ok(unreliable.prompt.endsWith('?'), 'prompt normalized to a question');
  assert.equal(Object.keys(s.scores[unreliable.id]).length, s.dataset.rows.length);
  const t = scoreTable(s);
  assert.equal(t.values.length, s.dataset.rows.length);
  assert.equal(s.labels[unreliable.id]['1'], 1);
  assert.ok(s.rounds.length >= 1);
});

test('P8, P9, P10, P11, P12 concept operations', async () => {
  setProvider(fakeProvider);
  const s = freshState();
  const c = await P.addConcept(s, { name: 'Waiting', prompt: 'Does the text mention waiting?' });
  assert.equal(s.concepts.length, 1);
  await assert.rejects(() => P.addConcept(s, { name: 'waiting', prompt: 'dup?' }));
  const before = s.conceptsVersion;
  await P.editConcept(s, c.id, { name: 'Waiting time', prompt: 'Does the text mention waiting time?' });
  assert.equal(s.conceptsVersion, before + 1);
  assert.equal(s.conceptsHistory.at(-1).concepts[0].name, 'Waiting');
  await P.addConcept(s, { name: 'Other', prompt: 'Other?' });
  const merged = await P.suggestMerge(s, s.concepts.map((x) => x.id));
  assert.equal(merged.name, 'Merged');
  const subs = await P.suggestSplit(s, c.id);
  assert.equal(subs.length, 2);
  P.setThreshold(s, 1);
  assert.equal(Object.values(s.labels[c.id]).reduce((a, b) => a + b, 0), 0);
  assert.throws(() => P.setThreshold(s, 2));
  const detail = P.conceptDetail(s, c.id);
  assert.equal(detail.matches.length + detail.nonMatches.length, s.dataset.rows.length);
});

test('P3-P5 matrix compose and normalization', () => {
  const rows = [{ id: '1', g: 'a' }, { id: '2', g: 'a' }, { id: '3', g: 'b' }];
  const slices = makeSlices(rows, { groupBy: 'g' });
  assert.deepEqual(slices.map((x) => x.name), ['All', 'a', 'b']);
  const m = composeMatrix([{ id: 'c1', name: 'C' }], slices, { c1: { 1: 1, 2: 0, 3: 1 } });
  assert.deepEqual(m.cells[0].map((x) => x.count), [2, 1, 1]);
  const bySlice = normalizeMatrix(m, 'by_slice');
  assert.equal(bySlice.cells[0][2].value, 1);
  const byConcept = normalizeMatrix(m, 'by_concept');
  assert.equal(byConcept.cells[0][1].value, 0.5);
  const filtered = makeSlices(rows, { filterColumn: 'g', filterValue: 'a' });
  assert.equal(filtered[0].docIds.length, 2);
});
