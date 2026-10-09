import { describe, expect, it } from 'vitest';
import { sampleHousing } from '../data/sample';
import { composeQuery, editRequestToScript, profileTable, queryFromChart, composeViews } from '../tools/tool1_spec';
import { ALL_HARD, DEFAULT_WEIGHTS, composeAnchoredProgram, composeProgram, extractFeatures, matchAdjustments, updateWeights } from '../tools/tool2_recommender';
import { runEditScript } from '../tools/tool4_vegalite';
import { runPipeline } from '../pipeline';
import { MARKS, CHANNELS, type ChartRequest } from '../types';

const table = sampleHousing();
const schema = profileTable(table, { includedColumns: table.columns, rowLimit: 0, typeOverrides: {} });
const req = (fields: string[], extra = 1): ChartRequest => ({
  fields, marks: [...MARKS], channels: [...CHANNELS], maxExtraFields: extra, hard: { ...ALL_HARD }, topK: 12,
});

describe('process 1', () => {
  it('profiles types', () => {
    const t = Object.fromEntries(schema.fields.map((f) => [f.name, f.type]));
    expect(t).toMatchObject({ listing_date: 'temporal', district: 'nominal', bedrooms: 'ordinal', price_k: 'quantitative' });
  });
});

describe('process 2', () => {
  for (const [fields, extra] of [[['price_k'], 1], [['price_k', 'district'], 1], [[], 1], [['price_k', 'area_m2'], 2], [['listing_date', 'price_k'], 1]] as [string[], number][]) {
    it(`recommends for ${fields.join(',') || '(none)'} +${extra}`, () => {
      const r = req(fields, extra);
      const q = composeQuery(schema, r);
      const prog = composeProgram(schema, q, r, DEFAULT_WEIGHTS);
      const run = runPipeline(prog, schema.rows, 12, 'c');
      console.log(fields, extra, `${run.ms.toFixed(0)}ms`, run.selected.slice(0, 4).map((c) => `${c.cost} ${c.solution.mark} ${c.solution.encodings.map((e) => `${e.channel}=${e.aggregate !== 'none' ? e.aggregate + '(' : ''}${e.bin ? 'bin(' : ''}${e.field}`).join(' ')}`));
      expect(run.errors).toEqual([]);
      expect(run.selected.length).toBeGreaterThan(3);
      for (const c of run.selected) for (const f of fields) expect(c.solution.encodings.some((e) => e.field === f)).toBe(true);
    });
  }
});

describe('processes 3-8', () => {
  const r = req(['price_k', 'district']);
  const q = composeQuery(schema, r);
  const run = runPipeline(composeProgram(schema, q, r, DEFAULT_WEIGHTS), schema.rows, 12, 'c');
  it('process 3: related charts', () => {
    const rel = runPipeline(composeAnchoredProgram(schema, run.selected[0], DEFAULT_WEIGHTS), schema.rows, 8, 'r');
    console.log(`anchored ${rel.ms.toFixed(0)}ms`, rel.selected.slice(0, 4).map((c) => `${c.cost} ${c.solution.mark} ${c.solution.encodings.map((e) => e.channel + '=' + e.field).join(' ')}`));
    expect(rel.selected.length).toBeGreaterThan(3);
    expect(rel.errors).toEqual([]);
  });
  it('processes 4-7: specify, compose, edit, match', () => {
    const q2 = queryFromChart(run.selected[1]);
    const comp = composeViews(q2, run.selected[2], schema);
    expect(comp.views.length).toBe(2);
    const script = editRequestToScript({ op: 'add_field', field: 'property_type', channel: 'color' }, { target: 'all_views', layout: 'hconcat' });
    const out = runEditScript(script, q2, comp, schema);
    expect(out.query.encodings.some((e) => e.field === 'property_type')).toBe(true);
    expect(out.composition!.views[1].encodings.some((e) => e.field === 'property_type')).toBe(true);
    const m = matchAdjustments(out.query, script, r, schema);
    console.log(m.problem, m.adjustments.map((a) => a.summary));
    expect(m.adjustments.length).toBeGreaterThan(0);
    const q3 = runEditScript(m.adjustments[0].script, out.query, null, schema).query;
    expect(q3).not.toEqual(out.query);
  });
  it('process 8: learns weights', () => {
    const [a, b] = [run.selected[0], run.selected[5]];
    const feats = extractFeatures({ better: b.id, worse: a.id }, run.selected);
    const { weights, changed } = updateWeights(DEFAULT_WEIGHTS, feats);
    console.log(feats, changed);
    expect(changed.length).toBeGreaterThan(0);
    expect(weights).not.toEqual(DEFAULT_WEIGHTS);
  });
});
