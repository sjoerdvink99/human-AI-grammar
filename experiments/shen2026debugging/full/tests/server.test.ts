import { test } from 'node:test';
import assert from 'node:assert/strict';
import { retrieve, getStore } from '../server/kb/vectorstore.ts';
import { validateSpec } from '../server/validate.ts';
import { composeHistoricalContext } from '../server/context.ts';
import { parseJsonReply } from '../server/llm.ts';
import { describeAnnotation } from '../shared/annotation.ts';

test('tool_1 match returns 5 docs per plan, relevant first', () => {
  const docs = retrieve([{ title: 'Sort bars by value', approach: 'use sort -y on the x channel' }, { title: 'Fix timezone', approach: 'utc timeUnit off by one day' }, { title: 'x', approach: 'log scale zero' }], 'bar chart');
  assert.equal(docs.length, 3);
  docs.forEach((d) => assert.equal(d.length, 5));
  assert.match(docs[0][0].title.toLowerCase(), /sort/);
  assert.ok(docs[1].slice(0, 3).some((d) => /utc|time/i.test(d.text)));
  assert.ok(getStore().docs.length >= 40);
});

test('validateSpec accepts valid and rejects invalid specs', () => {
  assert.equal(validateSpec(JSON.stringify({ data: { values: [{ a: 1 }] }, mark: 'bar', encoding: { x: { field: 'a', type: 'quantitative' } } })).valid, true);
  assert.equal(validateSpec('{not json').valid, false);
  assert.equal(validateSpec(JSON.stringify({ data: { values: [] }, encoding: {} })).valid, false);
});

test('tool_3 compose accumulates rounds', () => {
  const h1 = composeHistoricalContext({ question: 'q', defectiveSpec: '{}', intent: 'i', plans: [], summaries: [], selectedSpec: 's1', feedbackIntent: ' f1 ' });
  const h2 = composeHistoricalContext({ question: 'q', defectiveSpec: '{}', intent: 'i', previous: h1, plans: [], summaries: [], selectedSpec: 's2', feedbackIntent: 'f2' });
  assert.equal(h1.rounds.length, 1);
  assert.equal(h2.rounds.length, 2);
  assert.equal(h2.rounds[0].feedbackIntent, 'f1');
});

test('parseJsonReply handles fences and prose', () => {
  assert.deepEqual(parseJsonReply('Here:\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(parseJsonReply('ok {"plans":[1]} done'), { plans: [1] });
});

test('describeAnnotation includes data coordinates', () => {
  const t = describeAnnotation({ width: 100, height: 50, shapes: [{ kind: 'rect', color: 'red', points: [{ x: 1, y: 2 }, { x: 30, y: 40 }], dataPoints: [{ x: 'A', y: 10 }] }] });
  assert.match(t, /rectangle/);
  assert.match(t, /x="A"/);
});
