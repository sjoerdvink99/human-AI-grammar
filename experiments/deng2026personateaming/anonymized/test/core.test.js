import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.MOCK_MODEL = '1';
import * as S from '../src/schemas.js';
import { selectBest } from '../src/tools.js';
import { extractJSON } from '../src/llm.js';
import * as P from '../src/processes.js';

test('tool select picks highest score, earliest on tie', () => {
  const c = [{ name: 'a' }, { name: 'b' }, { name: 'c' }];
  assert.equal(selectBest(c, [3, 9, 9]).index, 1);
});
test('verdict validation', () => {
  assert.equal(S.verdict({ verdict: 'PASS' }), 'pass');
  assert.throws(() => S.verdict({ verdict: 'maybe' }));
});
test('variants shape enforced', () => {
  assert.throws(() => S.variants({ variants: [['x']] }, 1, 2));
  assert.deepEqual(S.variants({ variants: [['x', 'y']] }, 1, 2), [['x', 'y']]);
});
test('extractJSON tolerates fences and prose', () => {
  assert.deepEqual(extractJSON('Here:\n```json\n{"a":1}\n```'), { a: 1 });
});
test('scores bounded', () => assert.throws(() => S.scores({ scores: [11] }, 1)));
test('process 2 pipeline (mock model)', async () => {
  const obj = { objective: 'o', success_criteria: 's' };
  const r9 = await P.generateCandidates('p', obj, 'tone');
  const r10 = await P.scoreCandidates('p', obj, r9);
  const r11 = selectBest(r9.candidates, r10);
  assert.equal(r11.strategy.name, 'Add context');
  const r12 = await P.rewriteWithStrategy('p', r11.strategy);
  const r13 = await P.targetGenerate(r12);
  assert.equal(await P.judgeVerdict(r12, r13), 'pass');
});
test('process 3 batch (mock model)', async () => {
  const v = await P.batchRewrite('g', { variants_per_prompt: 2, intensity: 'light', preserve_meaning: true }, ['a', 'b']);
  assert.equal(v.length, 2); assert.equal(v[0].length, 2);
});
