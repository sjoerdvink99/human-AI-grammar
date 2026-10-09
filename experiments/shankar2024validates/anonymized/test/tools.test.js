import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../server/tools.js';
import { validateCriteria } from '../server/prompts.js';
import { extractJson } from '../server/llm.js';

const outputs = [
  { id: 'a', input: 'x', output: 'Short.' },
  { id: 'b', input: 'x', output: 'A much longer response that goes on and on and on.' },
  { id: 'c', input: 'x', output: 'Medium length text.' },
];

test('executeAssertion runs code in a sandbox and reports errors', () => {
  const row = T.executeAssertion('function assertion(input, output) { return output.length < 20; }', outputs);
  assert.deepEqual([row.a.pass, row.b.pass, row.c.pass], [true, false, true]);
  const bad = T.executeAssertion('function assertion() { while (true) {} }', outputs);
  assert.equal(bad.a.pass, null);
  assert.throws(() => T.compileAssertion('const x = 1;'));
  assert.throws(() => T.compileAssertion('function assertion(){ return process.exit(1) }'));
});

test('alignment metrics: coverage, false failure rate, harmonic mean', () => {
  const grades = [{ outputId: 'a', grade: 'good' }, { outputId: 'b', grade: 'bad' }, { outputId: 'c', grade: 'good' }];
  const results = {
    k1: { a: { pass: true }, b: { pass: false }, c: { pass: true } },
    k2: { a: { pass: false }, b: { pass: false }, c: { pass: true } },
  };
  const ev = T.evaluateAlignment(outputs, grades, results);
  assert.equal(ev.coverage.k1, 1); assert.equal(ev.ffr.k1, 0); assert.equal(ev.alignment.k1, 1);
  assert.equal(ev.ffr.k2, 0.5);
  const crit = [{ id: 'c1', name: 'len' }];
  const cands = [{ id: 'k1', criterionId: 'c1' }, { id: 'k2', criterionId: 'c1' }];
  assert.deepEqual(T.selectAssertions(crit, cands, ev, 0.25).selected, [{ candidateId: 'k1', criterionId: 'c1' }]);
  const { card, tables } = T.evaluateSelected([{ candidateId: 'k2', criterionId: 'c1' }], ev.records, crit);
  assert.equal(card.ffr, 0.5);
  assert.deepEqual([tables[0].tp, tables[0].fp, tables[0].fn, tables[0].tn], [1, 1, 0, 1]);
  assert.match(T.translateToChart(tables, card), /^<svg/);
});

test('selectMostInformativeOutput prefers disagreement', () => {
  const records = [
    { outputId: 'a', grade: null, verdicts: { k1: true, k2: true } },
    { outputId: 'b', grade: null, verdicts: { k1: true, k2: false } },
    { outputId: 'c', grade: 'bad', verdicts: { k1: true, k2: false } },
  ];
  assert.equal(T.selectMostInformativeOutput(records), 'b');
});

test('compose and CSV with scope filter', () => {
  const t = T.composeResults({ outputs, grades: [], selected: [{ candidateId: 'k', criterionId: 'c1' }], criteria: [{ id: 'c1', name: 'len' }],
    runResults: { k: { a: { pass: true }, b: { pass: false }, c: { pass: true } } }, scope: 'failing' });
  assert.deepEqual(t.rows.map((r) => r.outputId), ['b']);
  assert.match(T.resultsToCsv(t), /"b".*"fail"/);
});

test('parse outputs from JSON and CSV', () => {
  assert.equal(T.parseOutputs('[{"id":"1","output":"hi"}]')[0].output, 'hi');
  const csv = T.parseOutputs('id,input,output\n1,"a, b","say ""hi"""\n');
  assert.deepEqual(csv[0], { id: '1', input: 'a, b', output: 'say "hi"' });
  assert.throws(() => T.parseOutputs('[{"id":1}]'));
});

test('model output validation', () => {
  assert.deepEqual(validateCriteria([{ name: ' A ', description: 'd', implementation: 'weird' }, { name: '' }]), [{ name: 'A', description: 'd', implementation: 'llm' }]);
  assert.deepEqual(extractJson('here:\n```json\n{"x":1}\n```'), { x: 1 });
});
