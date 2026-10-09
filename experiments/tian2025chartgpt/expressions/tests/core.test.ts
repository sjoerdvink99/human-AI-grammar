import { describe, expect, it } from 'vitest';
import { compile } from 'vega-lite';
import { composeSpec, configToSpec, specToConfig } from '../shared/spec.ts';
import { validateStep } from '../shared/steps.ts';
import { extractTableContext, loadTable } from '../server/tables.ts';
import { composeExamples, extractSubtaskAnswers, loadAnswerTemplates, nearestExamples, pretrainedWeights, selectTrainingExamples, train } from '../server/train.ts';
import { extractPrefix, retainPaths } from '../server/pipeline.ts';
import { loadNvbenchTriplets } from '../server/curate.ts';
import { parseJson } from '../server/llm.ts';

const ctx = extractTableContext(loadTable('cars'));

describe('table_context extraction', () => {
  it('infers column types', () => {
    const byName = Object.fromEntries(ctx.columns.map((c) => [c.name, c.type]));
    expect(byName.Origin).toBe('nominal');
    expect(byName.MPG).toBe('quantitative');
    expect(extractTableContext(loadTable('sales')).columns[0].type).toBe('temporal');
  });
});

describe('step validation', () => {
  it('rejects unknown fields and bad aggregates', () => {
    expect(() => validateStep('columns', { columns: ['Nope'] }, ctx, [])).toThrow();
    expect(() => validateStep('aggregate', { groupby: ['Origin'], aggregate: { op: 'mean', field: 'Origin' } }, ctx, [])).toThrow();
    const agg = validateStep('aggregate', { groupby: ['Origin'], aggregate: { op: 'mean', field: 'MPG' } }, ctx, []);
    expect(agg).toMatchObject({ aggregate: { as: 'mean_MPG' } });
    // after aggregation only groupby + output fields exist
    expect(() => validateStep('sort', { sort: { field: 'Weight', order: 'descending' } }, ctx, [agg])).toThrow();
  });
});

describe('subtask answers from answer templates, compose and train', () => {
  const triplets = loadNvbenchTriplets();
  const answers = extractSubtaskAnswers(triplets, loadAnswerTemplates());
  it('extracts all bundled triplets', () => expect(answers.every((a) => a.ok)).toBe(true));
  it('composes specs that compile with Vega-Lite', () => {
    for (const a of answers) {
      const t = triplets.find((x) => x.id === a.tripletId)!;
      const spec = composeSpec(a.steps!, extractTableContext(loadTable(t.table)));
      expect(() => compile({ ...spec, data: { values: [] } } as any)).not.toThrow();
    }
  });
  it('trains retrieval weights', () => {
    const ex = selectTrainingExamples(composeExamples(triplets, answers));
    const w = train(pretrainedWeights(), ex);
    expect(w.version).toBe(1);
    expect(nearestExamples(w, 'average mpg per origin', 'aggregate', 1)[0].tripletId).toBe('nv-02');
  });
  it('retains distinct composable paths and extracts prefixes', () => {
    const steps = answers[0].steps!;
    const kept = retainPaths([{ steps, score: -1 }, { steps, score: -2 }], ctx);
    expect(kept).toHaveLength(1);
    expect(extractPrefix(steps, 2)).toHaveLength(3);
  });
});

describe('configuration round trip', () => {
  it('spec -> config -> spec keeps transforms and encoding', () => {
    const a = extractSubtaskAnswers(loadNvbenchTriplets().slice(1, 2), loadAnswerTemplates())[0];
    const spec = composeSpec(a.steps!, ctx, 't');
    const cfg = specToConfig(spec);
    expect(cfg.sortX).toBe('by-y-descending');
    const back = configToSpec({ ...cfg, mark: 'line' });
    expect(back.transform).toEqual(spec.transform);
    expect(back.mark.type).toBe('line');
    expect(() => compile({ ...back, data: { values: [] } } as any)).not.toThrow();
  });
});

describe('model output parsing', () => {
  it('reads fenced JSON', () => expect(parseJson('here:\n```json\n{"a":[1]}\n```')).toEqual({ a: [1] }));
});
