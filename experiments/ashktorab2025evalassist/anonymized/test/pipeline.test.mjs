import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setProvider, parseJson } from '../src/llm.mjs';
import * as P from '../src/pipeline.mjs';
import { evaluateAgreement } from '../src/metrics.mjs';
import { translateEvaluator, executeEvaluator } from '../src/evaluator.mjs';
import { parseCsv, toCsv } from '../src/csv.mjs';
import { extractTemplate, listTemplates } from '../src/templates.mjs';

// Fake provider: answers each step's JSON contract from the ids in the prompt.
function fake({ prompt }) {
  const ids = [...prompt.matchAll(/id=(\S+)/g)].map((m) => m[1]);
  const pos = (id) => /great|fixed|thanks/i.test(prompt.split(`id=${id}`)[1]?.split('###')[0] ?? '');
  if (prompt.includes('"judgment"')) return Promise.resolve(JSON.stringify(ids.map((id) => ({ id, judgment: `Reasoning for ${id}. Verdict: ${pos(id) ? 'positive' : 'negative'}` }))));
  if (prompt.includes('"rationale": "<extracted')) return Promise.resolve(JSON.stringify(ids.map((id) => ({ id, rationale: `because ${id}` }))));
  if (prompt.includes('"scores"')) {
    const labels = JSON.parse(prompt.match(/Labels: (\[.*?\])/)[1]);
    return Promise.resolve('```json\n' + JSON.stringify(ids.map((id) => {
      const v = /Verdict: positive/.test(prompt.split(`id=${id}`)[1].split('###')[0]);
      return { id, scores: Object.fromEntries(labels.map((l, i) => [l, (i === 0) === v ? 0.8 : 0.2 / (labels.length - 1)])) };
    })) + '\n```');
  }
  if (prompt.includes('"label"')) return Promise.resolve(JSON.stringify(ids.map((id) => ({ id, label: 'Positive', rationale: 'ok' }))));
  return Promise.reject(new Error('unexpected prompt'));
}

const spec = { name: 'Sentiment', criterion: 'Is the text positive?', categories: [{ name: 'positive', definition: '' }, { name: 'negative', definition: '' }] };
const items = [{ id: 'a', text: 'This is great' }, { id: 'b', text: 'Awful service' }, { id: 'c', text: 'Thanks, fixed it' }];

test('validation enforces representation constraints', () => {
  assert.throws(() => P.validateSpec('categorical', { criterion: 'x', categories: [{ name: 'a' }] }), /two categories/);
  assert.throws(() => P.validateSpec('numeric', { criterion: 'x', scale: { min: 5, max: 1 } }), /min < max/);
  assert.throws(() => P.validateItems([{ id: 'a', text: 'x' }, { id: 'a', text: 'y' }]), /duplicate/);
  assert.deepEqual(P.labelSpace('numeric', P.validateSpec('numeric', { criterion: 'x', scale: { min: 1, max: 3 } })), ['1', '2', '3']);
});

test('compose never leaks human labels into prompts', () => {
  const prompts = P.composeJudgePrompts({ mode: 'categorical', items, context: { task_name: 'T' }, spec: P.validateSpec('categorical', spec), model: 'haiku' });
  assert.equal(prompts.length, 3);
  assert.match(prompts[0].prompt, /positive \| negative/);
});

test('full categorical pipeline + agreement', async () => {
  setProvider(fake);
  const s = await P.runPipeline({ mode: 'categorical', items, spec, model: 'haiku' });
  assert.deepEqual(s.final.map((x) => x.label), ['positive', 'negative', 'positive']);
  assert.match(s.verifyPrompts[0].prompt, /first-pass evaluation reached the verdict "positive"/);
  const t = evaluateAgreement({ mode: 'categorical', items, humanLabels: { a: 'positive', b: 'positive' }, prelim: s.prelim, final: s.final, rationales: s.rationales, labels: ['positive', 'negative'] });
  assert.equal(t.metrics.n_labelled, 2);
  assert.equal(t.metrics.accuracy, 0.5);
  assert.deepEqual(t.metrics.confusion.matrix, [[1, 1], [0, 0]]);
});

test('numeric agreement metrics', () => {
  const L = (arr) => arr.map(([itemId, label]) => ({ itemId, label, confidence: 1 }));
  const t = evaluateAgreement({ mode: 'numeric', items, humanLabels: { a: 5, b: 1, c: 3 }, prelim: L([['a', '4'], ['b', '1'], ['c', '3']]), final: L([['a', '5'], ['b', '2'], ['c', '3']]), rationales: [], labels: ['1', '2', '3', '4', '5'] });
  assert.equal(t.metrics.mae, 0.333);
  assert.equal(t.metrics.within_one, 1);
  assert.equal(t.metrics.accuracy, 0.667);
});

test('normaliseScores rejects junk and normalises', () => {
  assert.throws(() => P.normaliseScores({ x: 1 }, ['a', 'b']), /zero/);
  assert.deepEqual(P.normaliseScores({ A: 3, b: 1 }, ['a', 'b']), { a: 0.75, b: 0.25 });
});

test('deploy: translate + execute with label validation', async () => {
  setProvider(fake);
  const table = parseCsv('id,comment\n1,"Hello, world"\n2,"He said ""hi"""\n');
  assert.equal(table.rows[1].comment, 'He said "hi"');
  const compiled = translateEvaluator({ mode: 'categorical', spec, table, textColumn: 'comment' });
  assert.equal(compiled.output_columns.label, 'sentiment_label');
  const out = await executeEvaluator(compiled, table);
  assert.equal(out.rows[0].sentiment_label, 'positive');
  assert.equal(out.summary.positive, 2);
  assert.match(toCsv(out), /^id,comment,sentiment_label/);
});

test('templates extract spec + examples', () => {
  assert.ok(listTemplates().length >= 4);
  const ex = extractTemplate('helpfulness');
  assert.equal(ex.mode, 'numeric');
  assert.ok(P.validateSpec(ex.mode, ex.spec));
  assert.ok(ex.items.length > 0);
});

test('parseJson handles fences and prose', () => {
  assert.deepEqual(parseJson('Sure!\n```json\n[{"a":1}]\n```'), [{ a: 1 }]);
  assert.deepEqual(parseJson('Here: {"x": [1]} done'), { x: [1] });
});
