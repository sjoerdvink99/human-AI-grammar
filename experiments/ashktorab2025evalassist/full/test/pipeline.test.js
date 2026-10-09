import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SYSTEMX_FAKE_MODEL = '1';
const { composeDirectRequests, reorderRequests, buildDirectResults, runDirect, validateDirectSetup } = await import('../server/direct.js');
const { composePairRequests, swapPairs, selectWinner, runPairwise } = await import('../server/pairwise.js');
const { normalizeScores, argmax } = await import('../server/util.js');
const { criteriaToJson } = await import('../public/criteria-json.js');

const criteria = { name: 'Units', description: 'Both units?', options: [{ name: 'Yes', description: '' }, { name: 'No', description: '' }] };

test('compose skips empty responses and keeps indices', () => {
  const reqs = composeDirectRequests({ responses: ['a', ' ', 'b'], context: {}, criteria });
  assert.deepEqual(reqs.map((r) => r.responseIndex), [0, 2]);
});

test('reorder reverses options without mutating', () => {
  const reqs = composeDirectRequests({ responses: ['a'], context: {}, criteria });
  const rev = reorderRequests(reqs);
  assert.deepEqual(rev[0].options.map((o) => o.name), ['No', 'Yes']);
  assert.deepEqual(reqs[0].options.map((o) => o.name), ['Yes', 'No']);
});

test('normalizeScores validates keys and normalizes', () => {
  assert.deepEqual(normalizeScores({ probabilities: { yes: 2, No: 2 } }, ['Yes', 'No']), { Yes: 0.5, No: 0.5 });
  assert.throws(() => normalizeScores({ probabilities: { Maybe: 1 } }, ['Yes', 'No']));
  assert.equal(argmax({ Yes: 0.5, No: 0.5 }, ['Yes', 'No']), 'Yes');
});

test('validation rejects bad rubric', () => {
  assert.throws(() => validateDirectSetup({ responses: ['x'], criteria: { ...criteria, options: [criteria.options[0]] }, evaluator: 'haiku' }));
  assert.throws(() => validateDirectSetup({ responses: ['x'], criteria, evaluator: 'haiku', expected: ['Maybe'] }));
});

test('direct results flag positional bias and agreement', () => {
  const requests = composeDirectRequests({ responses: ['a', 'b'], context: {}, criteria });
  const r = buildDirectResults({
    requests, explanations: ['e1', 'e2'],
    scores: [{ Yes: 0.9, No: 0.1 }, { Yes: 0.2, No: 0.8 }], judgments: ['Yes', 'No'],
    reorderedScores: [{ Yes: 0.7, No: 0.3 }, { Yes: 0.6, No: 0.4 }], reorderedJudgments: ['Yes', 'Yes'],
    expected: ['Yes', 'Yes'],
  });
  assert.equal(r.rows[0].positional_bias, false);
  assert.equal(r.rows[1].positional_bias, true);
  assert.equal(r.summary.agreement_rate, 0.5);
  assert.ok(Math.abs(r.rows[0].confidence - 0.8) < 1e-9);
});

test('full direct run with fake model detects first-position bias', async () => {
  const res = await runDirect({ responses: ['a', 'b'], context: {}, criteria, evaluator: 'haiku', expected: ['Yes', null] });
  assert.equal(res.rows.length, 2);
  assert.equal(res.rows[0].judgment, 'Yes');
  assert.equal(res.rows[0].reordered_judgment, 'No');
  assert.equal(res.summary.positional_bias_count, 2);
});

test('pairwise compose / swap / winner', () => {
  const reqs = composePairRequests({ responses: ['a', 'b', 'c'], context: {}, criteria: { name: 'x', description: 'y' } });
  assert.equal(reqs.length, 3);
  const sw = swapPairs(reqs);
  assert.equal(sw[0].a.index, 1);
  assert.equal(selectWinner(reqs[0], { A: 0.3, B: 0.7 }), 1);
});

test('full pairwise run ranks and flags order sensitivity', async () => {
  const res = await runPairwise({ responses: ['a', 'b', 'c'], context: {}, criteria: { name: 'x', description: 'y' }, evaluator: 'haiku', expectedRanks: [1, 2, 3] });
  assert.equal(res.pairs.length, 3);
  assert.equal(res.summary.order_sensitive_count, 3); // fake model always prefers position A
  assert.equal(res.rows[0].rank, 1);
  assert.equal(res.summary.pair_agreement_rate, 1);
});

test('criteriaToJson', () => {
  const j = criteriaToJson('direct', criteria, { question: 'q' }, 'sonnet');
  assert.equal(j.type, 'direct');
  assert.deepEqual(j.context_fields, ['question']);
  assert.equal(j.options.length, 2);
  assert.equal(criteriaToJson('pairwise', { name: 'a', description: 'b' }).options, undefined);
});
