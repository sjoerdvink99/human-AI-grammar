import { test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sysx-'));
process.env.MOCK_MODEL = '1';

const { alignmentOf, computeStats, pickAdaptive, selectAssertions, reportCard } = await import('../server/alignment.js');
const { parsePairs, parseCSV } = await import('../server/data.js');
const { parseJSONReply } = await import('../server/llm.js');
const { runCodeAssertion, splitCriteria, implementCriteria, runMultiEval } = await import('../server/assertions.js');
const { inferCriteria } = await import('../server/models.js');
const store = await import('../server/session.js');

test('alignment = harmonic mean of coverage and 1-FFR', () => {
  const verdicts = new Map([['a', false], ['b', false], ['c', true], ['d', false]]);
  const grades = new Map([['a', 'bad'], ['b', 'bad'], ['c', 'good'], ['d', 'good']]);
  const m = alignmentOf(verdicts, grades);
  assert.equal(m.coverage, 1);
  assert.equal(m.ffr, 0.5);
  assert.ok(Math.abs(m.alignment - 2 / 3) < 1e-9);
});

test('parsePairs handles JSON and CSV', () => {
  const j = parsePairs(JSON.stringify([{ product: 'x', output: 'o1' }, { vars: { product: 'y' }, output: 'o2' }]));
  assert.deepEqual(j[0], { id: 'p1', vars: { product: 'x' }, output: 'o1' });
  assert.equal(j[1].vars.product, 'y');
  const c = parsePairs('product,output\n"a, b","said ""hi"""\nz,ok\n');
  assert.equal(c[0].vars.product, 'a, b');
  assert.equal(c[0].output, 'said "hi"');
  assert.throws(() => parsePairs('[{"product":"x"}]'));
  assert.equal(parseCSV('a,b\n1,2').length, 1);
});

test('parseJSONReply tolerates fences and prose', () => {
  assert.deepEqual(parseJSONReply('Sure!\n```json\n{"a": [1]}\n```'), { a: [1] });
  assert.deepEqual(parseJSONReply('here: {"a": "}"} trailing'), { a: '}' });
});

test('python runner executes assertions and reports errors', async () => {
  const pairs = [{ id: 'p1', vars: {}, output: 'short' }, { id: 'p2', vars: {}, output: 'x '.repeat(80) }];
  const ok = await runCodeAssertion('def assertion(output, inputs):\n    print("noise")\n    return len(output.split()) <= 50', pairs);
  assert.equal(ok.error, null);
  assert.deepEqual(ok.results.map((r) => r.pass), [true, false]);
  const bad = await runCodeAssertion('def nope(:', pairs);
  assert.match(bad.error, /SyntaxError/);
  const raises = await runCodeAssertion('def assertion(output, inputs):\n    return inputs["missing"]', pairs);
  assert.equal(raises.results[0].pass, null);
});

test('full flow with mock models: infer, implement, grade, select, report, multi-eval, refine', async () => {
  const sample = JSON.parse(fs.readFileSync(new URL('../data/sample.json', import.meta.url)));
  const s = store.createSession({ name: 't', prompt: sample.prompt, pipeline_pairs: parsePairs(JSON.stringify(sample.pairs)) });
  const crits = await inferCriteria(s);
  assert.ok(crits.length >= 2 && crits.every((c) => ['code', 'llm'].includes(c.evaluator)));
  s.criteria = crits.map((c) => ({ ...c, id: store.newId('c') }));
  const { code_criteria, llm_criteria } = splitCriteria(s.criteria);
  assert.equal(code_criteria.length, 1); assert.equal(llm_criteria.length, 1);

  await implementCriteria(s);
  assert.equal(s.jobs.implement.status, 'done');
  assert.equal(s.code_assertions.length, 2);
  assert.equal(s.grader_prompts.length, 2);
  assert.equal(s.code_results.length, 2 * s.pipeline_pairs.length);

  // Grade adaptively: the long smart-watch output (p5) is bad.
  for (let i = 0; i < 6; i++) {
    const stats = computeStats(s);
    const p = pickAdaptive(s, stats, () => 0);
    assert.ok(p);
    s.human_grades.push({ pair_id: p.id, grade: p.output.split(/\s+/).length > 50 ? 'bad' : 'good', explanation: '' });
  }
  if (!s.human_grades.some((g) => g.pair_id === 'p5')) s.human_grades.push({ pair_id: 'p5', grade: 'bad', explanation: 'too long' });
  const stats = computeStats(s);
  s.selected_assertions = selectAssertions(s, stats, 0.2);
  assert.equal(s.selected_assertions.length, 2);
  const codeSel = s.selected_assertions.find((a) => a.kind === 'code');
  assert.equal(codeSel.coverage, 1);
  const rc = reportCard(s);
  assert.equal(rc.confusion_matrices.length, 2);
  assert.ok(rc.alignment_metrics.aggregate.coverage === 1);

  await runMultiEval(s);
  assert.equal(s.evaluation_results.length, 2 * s.pipeline_pairs.length);
});
