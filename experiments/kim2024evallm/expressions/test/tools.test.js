import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../server/tools.js';
import { extractJson } from '../server/model.js';

const templates = [{ id: 'a', name: 'A', text: 'Do: {{input}}' }, { id: 'b', name: 'B', text: 'No placeholder' }];
const inputs = [{ id: 'i1', text: 'hello' }, { id: 'i2', text: 'world' }];
const criteria = [{ id: 'c1', name: 'Clarity', description: 'clear' }, { id: 'c2', name: 'Tone', description: 'polite' }];

test('parseDataset handles lines, csv, jsonl', () => {
  assert.equal(T.parseDataset('a\nb\n\n').length, 2);
  assert.deepEqual(T.parseDataset('input,x\n"hi, there",1\nyo,2').map((d) => d.text), ['hi, there', 'yo']);
  assert.deepEqual(T.parseDataset('{"input":"p"}\n{"text":"q"}').map((d) => d.text), ['p', 'q']);
});

test('composeGenerationPrompts fills placeholders and appends input when missing', () => {
  const p = T.composeGenerationPrompts({ templates, inputs, task: 't' });
  assert.equal(p.length, 4);
  assert.equal(p[0].prompt, 'Do: hello');
  assert.match(p[1].prompt, /Input:\nhello$/);
});

test('composeEvaluationPrompts + parseEvaluation round trip with evidence validation', () => {
  const outputs = [{ templateId: 'a', inputId: 'i1', text: 'Hello friend, nice day' }, { templateId: 'b', inputId: 'i1', text: 'Go away' }];
  const [ep] = T.composeEvaluationPrompts({ task: 't', inputs: [inputs[0]], outputs, criteria, templateIds: ['a', 'b'], shuffle: false });
  assert.deepEqual(ep.labelMap, { A: 'a', B: 'b' });
  const raw = { criteria: criteria.map((c) => ({ criterion_id: c.id, explanation: 'x', ratings: [{ output: 'A', score: 9, evidence: ['Hello friend', 'invented quote'] }, { output: 'Output B', score: 2, evidence: [] }] })) };
  const evs = T.parseEvaluation(raw, ep, outputs, 5);
  assert.equal(evs.length, 2);
  assert.equal(evs[0].scores.a, 5); // clamped
  assert.deepEqual(evs[0].evidence.a, ['Hello friend']); // non-verbatim quote dropped
  assert.throws(() => T.parseEvaluation({ criteria: [] }, ep, outputs, 5));
});

test('compare, testRetest, interRater, validationAccuracy', () => {
  const ev = (inputId, criterionId, trial, a, b) => ({ inputId, criterionId, trial, scores: { a, b } });
  const evaluations = [ev('i1', 'c1', 0, 5, 3), ev('i1', 'c1', 1, 4, 4), ev('i2', 'c1', 0, 2, 4), ev('i2', 'c1', 1, 1, 5)];
  const { comparisons, performance } = T.compare({ evaluations, criteria: [criteria[0]], templateIds: ['a', 'b'] });
  assert.equal(comparisons.find((c) => c.inputId === 'i1').winner, 'a');
  assert.equal(performance.find((p) => p.templateId === 'b').wins, 1);
  const rr = T.testRetest({ evaluations, criteria: [criteria[0]] });
  assert.equal(rr[0].reliability, 0.5);
  const ir = T.interRater({ evaluations, alternative: [ev('i1', 'c1', 0, 5, 1), ev('i2', 'c1', 0, 5, 1)], criteria: [criteria[0]] });
  assert.equal(ir.reliability[0].agreement, 0.5);
  const va = T.validationAccuracy({ evaluations: [ev('i1', 'c1', 0, 5, 3)], judgments: [{ inputId: 'i1', criterionId: 'c1', label: 'a' }], criteria });
  assert.equal(va.overall, 1);
});

test('kmeans separates obvious clusters and sampleByClusters picks per cluster', () => {
  const vecs = [[0, 0], [0.1, 0], [10, 10], [10, 10.1]];
  const a = T.kmeans(vecs, 2);
  assert.equal(a[0], a[1]); assert.equal(a[2], a[3]); assert.notEqual(a[0], a[2]);
  const ins = vecs.map((_, i) => ({ id: `x${i}` }));
  const s = T.sampleByClusters(ins, Object.fromEntries(ins.map((x, i) => [x.id, a[i]])), 1);
  assert.equal(s.length, 2);
});

test('parseUpload and history extraction', () => {
  const u = T.parseUpload('input,sysA,sysB\nq1,a1,b1\nq2,a2,b2');
  assert.equal(u.systems.length, 2); assert.equal(u.outputs.length, 4);
  const [sess] = T.composeSessions([{ id: 'r', createdAt: 'now', templates, criteria, comparisons: [{ winner: 'a' }], inputs }]);
  assert.equal(sess.winRates[0].winRate, 1);
  assert.equal(T.extractDefinition(sess, { type: 'criterion', id: 'c2' }).definition.name, 'Tone');
});

test('extractJson tolerates fenced output', () => {
  assert.deepEqual(extractJson('```json\n{"a":1}\n```'), { a: 1 });
});
