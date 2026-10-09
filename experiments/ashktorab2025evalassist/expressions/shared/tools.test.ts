import { describe, expect, it } from 'vitest';
import {
  composeDirectRequests,
  composePairwiseRequests,
  evaluateDirect,
  evaluatePairwise,
  pairwiseRowToInputs,
  parseCriteriaJson,
  ranksFromWins,
  reorderDirectRequests,
  reversePairwiseRequests,
  selectJudgment,
  selectPairWinner,
  translateCriteria,
  validateDirectCriteria,
} from './tools.ts';
import type { DirectCriteria } from './types.ts';

const crit: DirectCriteria = {
  name: 'Tone',
  description: 'Is the tone professional?',
  options: [
    { name: 'Yes', description: 'professional' },
    { name: 'No', description: 'not professional' },
  ],
};

describe('direct tools', () => {
  it('composes one request per response and reorders options', () => {
    const reqs = composeDirectRequests(['a', 'b'], [{ name: 'q', value: 'x' }, { name: '', value: '' }], crit, 'haiku');
    expect(reqs).toHaveLength(2);
    expect(reqs[0].context).toEqual([{ name: 'q', value: 'x' }]);
    expect(reorderDirectRequests(reqs)[0].optionOrder).toEqual(['No', 'Yes']);
  });
  it('selects argmax', () => {
    expect(selectJudgment({ Yes: 0.2, No: 0.8 }, ['Yes', 'No'])).toBe('No');
  });
  it('evaluates agreement and bias', () => {
    const r = evaluateDirect({
      responses: ['a', 'b'],
      expected: ['Yes', null],
      judgments: ['Yes', 'No'],
      reorderedJudgments: ['Yes', 'Yes'],
      explanations: ['e1', 'e2'],
      scores: [{}, {}],
      reorderedScores: [{}, {}],
    });
    expect(r.summary).toEqual({ total: 2, withExpected: 1, agreements: 1, positionalBias: 1 });
  });
  it('validates criteria', () => {
    expect(validateDirectCriteria({ ...crit, options: [crit.options[0]] })).toHaveLength(1);
  });
});

describe('pairwise tools', () => {
  it('builds all pairs, reverses, and ranks', () => {
    const reqs = composePairwiseRequests(['a', 'b', 'c'], [], { name: 'n', description: 'd' }, 'haiku');
    expect(reqs.map((r) => r.shown)).toEqual([[0, 1], [0, 2], [1, 2]]);
    const rev = reversePairwiseRequests(reqs);
    expect(rev[0].shown).toEqual([1, 0]);
    expect(rev[0].responseA).toBe('b');
    expect(selectPairWinner({ A: 0.9, B: 0.1 }, rev[0])).toBe(1);
    expect(ranksFromWins([2, 0, 1])).toEqual([1, 3, 2]);
    const res = evaluatePairwise({
      responses: ['a', 'b', 'c'],
      expectedRanks: [1, null, 3],
      requests: reqs,
      winners: [0, 0, 1],
      reversedWinners: [0, 2, 1],
      explanations: ['', '', ''],
      scores: reqs.map(() => ({ A: 1, B: 0 })),
      reversedScores: reqs.map(() => ({ A: 1, B: 0 })),
    });
    expect(res.rows.map((r) => r.rank)).toEqual([1, 2, 3]);
    expect(res.summary).toEqual({ total: 3, withExpected: 2, agreements: 2, positionalBias: 1 });
  });
});

describe('bulk tools', () => {
  it('round-trips criteria JSON', () => {
    const j = translateCriteria('direct', crit);
    expect(parseCriteriaJson(JSON.parse(JSON.stringify(j)))).toEqual(j);
    expect(() => parseCriteriaJson({ format: 'x' })).toThrow();
  });
  it('reads pairwise rows', () => {
    const r = pairwiseRowToInputs({ question: 'q', response_a: '1', response_b: '2' });
    expect(r.responses).toEqual(['1', '2']);
    expect(r.context).toEqual([{ name: 'question', value: 'q' }]);
  });
});
