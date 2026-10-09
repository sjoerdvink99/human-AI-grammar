import { describe, expect, it } from 'vitest';
import type { Evaluation, Verdict } from '../shared/types';
import { aggregateComparisons, fleissKappa, interRater, majority, performanceOverview, testRetestReliability, validationAccuracy } from '../shared/stats';
import { findSpans, validateEvidence } from '../shared/evidence';
import { parseCsv, parseDatasetFile, parseUploadedPairs } from '../shared/parse';
import { applyRevisions } from '../shared/revisions';
import { kmeans } from '../server/cluster';
import { diverseSample } from '../server/sampling';
import { hashedTfidf } from '../server/embed';
import { composeEvaluationPrompt, composeGenerationPrompt } from '../server/compose';

const ev = (inputId: string, criterionId: string, trial: number, winner: Verdict, evaluator = 'm2'): Evaluation => ({
  inputId,
  criterionId,
  trial,
  evaluator,
  winner,
  scoreA: winner === 'A' ? 8 : 5,
  scoreB: winner === 'B' ? 8 : 5,
  explanation: '',
  evidenceA: [],
  evidenceB: [],
});

describe('stats (tool_1 evaluate)', () => {
  it('majority vote', () => {
    expect(majority(['A', 'A', 'B'])).toBe('A');
    expect(majority(['A', 'B'])).toBe('tie');
    expect(majority(['tie', 'tie', 'B'])).toBe('tie');
  });

  it('aggregates comparisons and overview', () => {
    const evals = [ev('1', 'c', 0, 'A'), ev('1', 'c', 1, 'A'), ev('2', 'c', 0, 'B'), ev('2', 'c', 1, 'A')];
    const cmp = aggregateComparisons(evals);
    expect(cmp.find((c) => c.inputId === '1')).toMatchObject({ winner: 'A', consistency: 'consistent' });
    expect(cmp.find((c) => c.inputId === '2')).toMatchObject({ winner: 'tie', consistency: 'inconsistent' });
    const perf = performanceOverview([{ id: 'c', name: 'C', description: '' }], cmp);
    expect(perf[0]).toMatchObject({ A: 1, B: 0, tie: 1, winRateA: 0.5 });
    const tr = testRetestReliability([{ id: 'c', name: 'C', description: '' }], evals, cmp);
    expect(tr[0].percentConsistent).toBe(0.5);
  });

  it("Fleiss' kappa matches the textbook example", () => {
    // Fleiss (1971)-style toy: perfect agreement → 1
    expect(fleissKappa([['A', 'A'], ['B', 'B'], ['tie', 'tie']], ['A', 'B', 'tie'])).toBeCloseTo(1);
    // Wikipedia example (10 subjects, 14 raters, 5 categories) → 0.210
    const table = [
      [0, 0, 0, 0, 14], [0, 2, 6, 4, 2], [0, 0, 3, 5, 6], [0, 3, 9, 2, 0], [2, 2, 8, 1, 1],
      [7, 7, 0, 0, 0], [3, 2, 6, 3, 0], [2, 5, 3, 2, 2], [6, 5, 2, 1, 0], [0, 2, 2, 3, 7],
    ];
    const cats = ['1', '2', '3', '4', '5'] as const;
    const ratings = table.map((row) => row.flatMap((n, j) => Array<string>(n).fill(cats[j])));
    expect(fleissKappa(ratings, cats as unknown as string[])).toBeCloseTo(0.21, 2);
  });

  it('inter-rater categories and validation accuracy', () => {
    const crit = [{ id: 'c', name: 'C', description: '' }];
    const p = [ev('1', 'c', 0, 'A'), ev('2', 'c', 0, 'A'), ev('3', 'c', 0, 'A')];
    const a = [ev('1', 'c', 0, 'A', 'm4'), ev('2', 'c', 0, 'tie', 'm4'), ev('3', 'c', 0, 'B', 'm4')];
    const ir = interRater(crit, p, a);
    expect(ir.comparisons.map((c) => c.category)).toEqual(['agree', 'partial', 'disagree']);
    expect(ir.reliability[0].percentAgreement).toBeCloseTo(1 / 3);
    const acc = validationAccuracy(crit, { '1': { c: 'A' }, '2': { c: 'B' } }, p);
    expect(acc[0]).toMatchObject({ correct: 1, total: 2, accuracy: 0.5 });
  });
});

describe('evidence (tool_1 extract / translate)', () => {
  it('keeps only verbatim fragments and finds spans', () => {
    const out = 'The cat sat on the  mat. It was happy.';
    expect(validateEvidence(out, ['cat sat on the mat', 'dog barked', '"It was happy."'])).toEqual(['cat sat on the mat', 'It was happy.']);
    const spans = findSpans(out, ['cat sat on the mat']);
    expect(out.slice(spans[0].start, spans[0].end)).toBe('cat sat on the  mat');
  });
});

describe('parsing uploads', () => {
  it('parses CSV with quotes', () => {
    expect(parseCsv('a,b\n"x, y","he said ""hi"""\n')).toEqual([['a', 'b'], ['x, y', 'he said "hi"']]);
  });
  it('parses datasets', () => {
    expect(parseDatasetFile('d.txt', 'one\n\ntwo\n')).toEqual(['one', 'two']);
    expect(parseDatasetFile('d.csv', 'id,input\n1,hello\n2,world')).toEqual(['hello', 'world']);
    expect(parseDatasetFile('d.json', '[{"input":"a"},"b"]')).toEqual(['a', 'b']);
  });
  it('parses uploaded pairs', () => {
    expect(parseUploadedPairs('p.csv', 'input,output_a,output_b\nq,x,y')).toEqual([{ input: 'q', outputA: 'x', outputB: 'y' }]);
    expect(() => parseUploadedPairs('p.csv', 'input,foo\nq,x')).toThrow();
  });
});

describe('clustering and diverse sampling (tool_2 assign, tool_1 select)', () => {
  it('separates obvious clusters and samples across them', () => {
    const texts = ['cats purr', 'cats meow', 'cats nap', 'stock market fell', 'stock market rose', 'stock prices market'];
    const labels = kmeans(hashedTfidf(texts), 2);
    expect(labels[0]).toBe(labels[1]);
    expect(labels[3]).toBe(labels[4]);
    expect(labels[0]).not.toBe(labels[3]);
    const inputs = texts.map((t, i) => ({ id: String(i), text: t }));
    const sample = diverseSample(inputs, labels, 2);
    expect(new Set(sample.map((s) => labels[Number(s.id)])).size).toBe(2);
  });
});

describe('compose (tool_1 compose)', () => {
  it('fills the input placeholder', () => {
    expect(composeGenerationPrompt({ id: 'A', name: 'A', text: 'Do: {{input}}!' }, 'x').user).toBe('Do: x!');
    expect(composeGenerationPrompt({ id: 'A', name: 'A', text: 'Do it' }, 'x').user).toBe('Do it\n\nx');
  });
  it('swaps order on request', () => {
    const p = composeEvaluationPrompt({ task: 't', input: 'i', outputA: 'AAA', outputB: 'BBB', criteria: [], swap: true });
    expect(p.user.indexOf('BBB')).toBeLessThan(p.user.indexOf('AAA'));
  });
});

describe('criteria revisions (process 7 human modify)', () => {
  it('applies refine, merge and split', () => {
    const crit = [
      { id: 'a', name: 'A', description: 'a' },
      { id: 'b', name: 'B', description: 'b' },
      { id: 'c', name: 'C', description: 'c' },
    ];
    const out = applyRevisions(crit, [
      { id: '1', kind: 'merge', targetIds: ['a', 'b'], reason: '', proposed: [{ name: 'AB', description: 'ab' }] },
      { id: '2', kind: 'split', targetIds: ['c'], reason: '', proposed: [{ name: 'C1', description: '' }, { name: 'C2', description: '' }] },
    ]);
    expect(out.map((c) => c.name)).toEqual(['AB', 'C1', 'C2']);
    const refined = applyRevisions(crit, [{ id: '3', kind: 'refine', targetIds: ['b'], reason: '', proposed: [{ name: 'B2', description: 'better' }] }]);
    expect(refined[1]).toEqual({ id: 'b', name: 'B2', description: 'better' });
  });
});
