import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAssertion, tool2_executeCodeAssertions } from '../server/executor.js';
import * as m from '../server/metrics.js';
import { validateCriterion, validatePairs, tool3_composeTable, pairsForRunRequest } from '../server/ops.js';
import { tool3_renderReport } from '../server/report.js';
import { extractJson } from '../server/model.js';

const pairs = [
  { id: 'a', input: 'x', output: 'short' },
  { id: 'b', input: 'x', output: 'a much longer output here' },
  { id: 'c', input: 'x', output: 'tiny' },
  { id: 'd', input: 'x', output: 'another long output text' },
];

test('code assertions run in the VM, errors and infinite loops count as failures', () => {
  assert.equal(runAssertion('function assert(i, o) { return o.length < 10 }', pairs[0]).pass, true);
  assert.equal(runAssertion('function assert(i, o) { return o.length < 10 }', pairs[1]).pass, false);
  const err = runAssertion('function assert() { throw new Error("boom") }', pairs[0]);
  assert.equal(err.pass, false); assert.match(err.detail, /boom/);
  assert.match(runAssertion('function assert() { while (true) {} }', pairs[0]).detail, /timed out/);
  assert.match(runAssertion('const x = 1;', pairs[0]).detail, /define function assert/);
  assert.equal(runAssertion('function assert() { return typeof process === "undefined" && typeof require === "undefined" }', pairs[0]).pass, true);
});

test('tool1_evaluate computes selectivity, alignment, confidence; select picks by threshold', () => {
  const code_assertions = [
    { id: 'short', criterionId: 'c1', kind: 'code', name: 'short', code: 'function assert(i, o) { return o.length < 10 }' },
    { id: 'never', criterionId: 'c1', kind: 'code', name: 'never', code: 'function assert() { return false }' },
  ];
  const code_results = tool2_executeCodeAssertions(code_assertions, pairs, '');
  const preliminary_grades = { a: { grade: 'good' }, b: { grade: 'bad' } };
  const human_grades = { c: { grade: 'good' } };
  const ev = m.tool1_evaluate({ pipeline_pairs: pairs, preliminary_grades, human_grades, code_results, llm_results: [] });
  assert.equal(Object.keys(ev.human_grades).length, 3);
  assert.equal(ev.assertion_selectivities.short, 0.5);
  assert.equal(ev.assertion_alignments.short.coverage, 1);
  assert.equal(ev.assertion_alignments.short.ffr, 0);
  assert.equal(ev.assertion_alignments.never.ffr, 1);
  assert.ok(ev.output_confidences.d > ev.output_confidences.a);

  const sampled = m.tool1_selectSampledPair({ pipeline_pairs: pairs, ...ev });
  assert.equal(sampled.id, 'd');

  const sel = m.tool1_selectAssertions({ criteria: [{ id: 'c1', name: 'Short' }], code_assertions, grader_prompts: [], assertion_alignments: ev.assertion_alignments, false_failure_threshold: 0.2 });
  assert.equal(sel.length, 1); assert.equal(sel[0].assertionId, 'short');

  const am = m.tool1_alignmentMetrics({ selected_assertions: sel, human_grades: ev.human_grades, code_results, llm_results: [] });
  assert.deepEqual([am.alignment_metrics.tp, am.alignment_metrics.fp], [1, 0]);
  assert.match(tool3_renderReport(am), /^<svg/);
});

test('preliminary pair selection returns the first ungraded pair', () => {
  assert.equal(m.tool1_selectPreliminaryPair({ pipeline_pairs: pairs, preliminary_grades: { a: { grade: 'good' } } }).id, 'b');
});

test('validation of criteria and pairs', () => {
  assert.throws(() => validateCriterion({ name: 'x', description: 'y', implementation: 'python' }));
  assert.throws(() => validateCriterion({ name: '', description: 'y', implementation: 'code' }));
  assert.equal(validateCriterion({ name: 'x', description: 'y', implementation: 'llm' }).implementation, 'llm');
  assert.deepEqual(validatePairs([{ output: 'o' }, { id: 'p1', output: 'q' }]).map(p => p.id), ['p1', 'p1_2']);
  assert.throws(() => validatePairs([]));
});

test('compose table and run-request scoping', () => {
  const sel = [{ assertionId: 's', criterionName: 'Short', kind: 'code' }];
  const t = tool3_composeTable({ selected_assertions: sel, evaluation_results: [{ assertionId: 's', pairId: 'a', pass: true }, { assertionId: 's', pairId: 'b', pass: false }], pairs: pairs.slice(0, 2), human_grades: {} });
  assert.deepEqual(t.rows.map(r => r.overall), ['pass', 'fail']);
  assert.equal(t.summary.passRate, 0.5);
  assert.equal(pairsForRunRequest('graded', pairs, { a: { grade: 'good' } }).length, 1);
  assert.equal(pairsForRunRequest('ungraded', pairs, { a: { grade: 'good' } }).length, 3);
});

test('extractJson handles fenced output', () => {
  assert.deepEqual(extractJson('here:\n```json\n{"a":1}\n```'), { a: 1 });
});
