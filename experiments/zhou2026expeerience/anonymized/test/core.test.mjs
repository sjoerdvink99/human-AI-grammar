import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateVariables, validateDatasets, generateQuestions, generateDatasets, evaluateCode } from '../lib/ops.mjs';
import { composePlan, planToMarkdown } from '../lib/compose.mjs';
import { extractJson } from '../lib/model.mjs';
import { highlight, lineRange } from '../public/util.js';

const vars = [{ name: 'Screen Time', role: 'independent', type: 'numeric' }, { name: 'sleep', role: 'dependent', type: 'bogus' }];

test('variables are normalised and validated', () => {
  const v = validateVariables(vars);
  assert.equal(v[0].name, 'screen_time');
  assert.equal(v[1].type, 'numeric');
  assert.throws(() => validateVariables([{ name: 'a' }, { name: 'A' }]), /Duplicate/);
  assert.throws(() => validateVariables([]), /At least one/);
});

test('datasets must use exactly the variable columns', () => {
  const v = validateVariables(vars);
  const out = validateDatasets([
    { name: 'ok', columns: ['sleep', 'screen_time', 'extra'], rows: [[1, 2, 3], [4, 5, 6], [7, 8, 9]] },
    { name: 'missing', columns: ['sleep'], rows: [[1], [2], [3]] },
  ], v);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].columns, ['screen_time', 'sleep']);
  assert.deepEqual(out[0].rows[0], [2, 1]);
  assert.throws(() => validateDatasets([], v), /No generated dataset/);
});

test('model operations run through callModel (mock provider)', async () => {
  assert.ok((await generateQuestions({ r1: 'sleep' })).r2.length >= 2);
  await assert.rejects(generateQuestions({ r1: ' ' }), /required/);
  const { r8 } = await generateDatasets({ r3: 'q', r6: 'h', r7: [{ name: 'screen_time' }, { name: 'sleep_quality' }, { name: 'age' }] });
  assert.equal(r8[0].columns.length, 3);
  assert.match((await evaluateCode({ r3: 'q', r6: 'h', r9: 'print(1)' })).r10, /Mock review/);
});

test('compose builds a deterministic plan from the state', () => {
  const code = 'import pandas as pd\ndf = pd.read_csv("x.csv")\n\nprint(df.mean())';
  const input = { r3: 'Does X affect Y?', r6: 'X raises Y.', r7: vars, r8: [{ name: 'd', scenario: 's', columns: ['screen_time', 'sleep'], rows: [[1, 2]] }], r9: code,
    r11: [{ title: 'Summarise', startLine: 4, endLine: 4 }, { title: 'Load', startLine: 1, endLine: 2 }] };
  const a = composePlan(input, { id: '1', createdAt: 't' });
  assert.deepEqual(a, composePlan(input, { id: '1', createdAt: 't' }));
  assert.equal(a.title, 'Does X affect Y');
  assert.equal(a.analysisSteps[0].title, 'Load');
  assert.equal(a.analysisSteps[0].code, 'import pandas as pd\ndf = pd.read_csv("x.csv")');
  assert.deepEqual(a.codeCoverage, { linesInSteps: 3, totalLines: 4 });
  assert.deepEqual(a.variables.independent, ['screen_time']);
  assert.match(planToMarkdown(a), /### 1\. Load/);
  assert.throws(() => composePlan({ ...input, r11: [{ title: 'bad', startLine: 3, endLine: 9 }] }), /invalid line range/);
  assert.throws(() => composePlan({ ...input, r11: [] }), /at least one step/);
});

test('ui helpers', () => {
  assert.match(highlight('def f(x): # hi\n  return "a<b"'), /tok-kw.*tok-fn.*tok-com/s);
  assert.ok(highlight('"a<b"').includes('&lt;'));
  const t = 'a\nb\nc\n';
  assert.deepEqual(lineRange(t, 0, 4), [1, 2]);   // "a\nb\n" ends at line break
  assert.deepEqual(lineRange(t, 2, 2), [2, 2]);
  assert.deepEqual(extractJson('here ```json\n{"a":1}\n```'), { a: 1 });
});
