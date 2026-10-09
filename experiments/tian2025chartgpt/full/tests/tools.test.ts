import { describe, expect, it } from 'vitest';
import { composeSpec, configToSpec, specToAnswers, specToConfig } from '../shared/config.ts';
import { SANITIZERS, validateAnswers } from '../shared/subtasks.ts';
import { extendPath, prune, selectTopK } from '../server/beam.ts';
import { CONTEXTS, NVBENCH_TRIPLETS } from '../server/tables.ts';
import { composeSupervisedExamples, extractSubtaskAnswers, pretrainedWeights, retrieveExemplars, selectTrainingExamples, train } from '../server/training.ts';
import { combineAbstract } from '../server/dataset.ts';
import { SEED_TRIPLETS } from '../data/seed/nvbench_triplets.ts';
import type { CandidatePath, StepAnswers } from '../shared/types.ts';

const sales = CONTEXTS.sales;

describe('table context (tool_2 extract)', () => {
  it('infers column types', () => {
    const t = Object.fromEntries(sales.columns.map((c) => [c.name, c.type]));
    expect(t).toMatchObject({ order_date: 'temporal', region: 'nominal', units: 'quantitative', revenue: 'quantitative' });
  });
});

describe('spec composition round-trips (tool_2 compose / tool_1 extract)', () => {
  it.each(SEED_TRIPLETS.map((s) => [s.id, s] as const))('%s', (_id, s) => {
    const ctx = CONTEXTS[s.tableId];
    expect(validateAnswers(s.answers, ctx)).toEqual({ valid: true });
    const spec = composeSpec(s.answers, ctx);
    expect(specToAnswers(spec, ctx)).toEqual(s.answers);
    // configuration round-trip (process 4)
    expect(configToSpec(specToConfig(spec, ctx), ctx)).toEqual(spec);
  });
});

describe('validation eliminates invalid candidates', () => {
  it('rejects unknown columns and mismatched encodings', () => {
    expect(SANITIZERS.columns(['nope'], sales, {})).toBeNull();
    expect(SANITIZERS.columns(['Region'], sales, {})).toEqual(['region']);
    expect(SANITIZERS.filters([{ column: 'region', op: '>', value: 3 }], sales, {})).toBeNull();
    expect(SANITIZERS.aggregation({ op: 'sum', field: 'region', timeUnit: null }, sales, { columns: ['region'] })).toBeNull();
    const prev: Partial<StepAnswers> = { columns: ['region', 'revenue'], aggregation: { op: 'sum', field: 'revenue', timeUnit: null }, chartType: 'bar' };
    expect(SANITIZERS.encoding({ x: 'region', y: 'units', color: null }, sales, prev)).toBeNull();
    expect(SANITIZERS.encoding({ x: 'region', y: 'revenue', color: null }, sales, prev)).toEqual({ x: 'region', y: 'revenue', color: null });
    expect(SANITIZERS.chartType('pie', sales, prev)).toBe('arc');
  });
});

describe('beam search (tool_2 select)', () => {
  it('extends, prunes and selects top-k distinct charts', () => {
    const root: CandidatePath = { answers: {}, logProb: 0, stepProbs: {} };
    const kids = extendPath(root, 'columns', [
      { answer: ['region', 'revenue'], probability: 0.6 },
      { answer: ['bogus'], probability: 0.3 },
      { answer: ['product', 'revenue'], probability: 0.1 },
    ], sales);
    expect(kids).toHaveLength(2);
    expect(kids[0].stepProbs.columns).toBeCloseTo(0.6) // invalid alternatives keep their mass;
    expect(prune(kids, 1)[0].answers.columns).toEqual(['region', 'revenue']);
    const full = SEED_TRIPLETS[0].answers;
    const paths: CandidatePath[] = [
      { answers: full, logProb: -1, stepProbs: {} },
      { answers: { ...full }, logProb: -2, stepProbs: {} },
      { answers: { ...full, chartType: 'line' }, logProb: -3, stepProbs: {} },
    ];
    const top = selectTopK(paths, sales, 3);
    expect(top).toHaveLength(2);
    expect(top[0].spec.mark.type).toBe('bar');
  });
});

describe('process 6 (tool_1 / model_1 train)', () => {
  it('builds sequential examples and an exemplar bank', () => {
    const sa = extractSubtaskAnswers(NVBENCH_TRIPLETS);
    const ex = composeSupervisedExamples(sa);
    expect(ex).toHaveLength(NVBENCH_TRIPLETS.length * 6);
    expect(ex[2].previousAnswers).toHaveProperty('filters');
    expect(ex[2].previousAnswers).not.toHaveProperty('aggregation');
    const { training, heldOut } = selectTrainingExamples(ex);
    expect(training.length + heldOut).toBe(ex.length);
    const w = train(pretrainedWeights(), training, heldOut);
    expect(w.exemplars.length).toBe(training.length / 6);
    const hits = retrieveExemplars(w, 'average salary by department', 1);
    expect(hits[0].tableId).toBe('employees');
  });
});

describe('process 5 (tool_1 compose)', () => {
  it('combines rounds without duplicates', () => {
    const base = NVBENCH_TRIPLETS[0];
    const a = { ...base, id: 'x-r1', abstractOf: base.id, utterance: 'revenue by area?', source: 'abstract' as const };
    const b = { ...a, id: 'x-r2', utterance: 'Revenue by area?' };
    const c = { ...a, id: 'x-r3', utterance: 'which region sells most' };
    expect(combineAbstract([a], [b, c]).map((t) => t.id)).toEqual(['x-r1', 'x-r3']);
  });
});
