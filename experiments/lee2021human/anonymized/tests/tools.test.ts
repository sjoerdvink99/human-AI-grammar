import { describe, expect, it } from 'vitest';
import corpus from '../data/corpus.json';
import { assignVerdicts, composeScores } from '../server/tools/compose';
import { executeSpec } from '../server/tools/execute';
import { extractFeatureTable, extractFeatures, FEATURE_NAMES } from '../server/tools/extract';
import { applyFix } from '../server/tools/modify';
import { renderReport } from '../server/tools/translate';

const truncatedBar = {
  data: { url: 'datasets/sales.json' },
  mark: 'bar',
  encoding: { x: { field: 'product', type: 'nominal' }, y: { aggregate: 'sum', field: 'revenue', type: 'quantitative', scale: { zero: false } } },
};

describe('tool_1 extract', () => {
  it('produces one row per corpus chart with every feature (r3)', () => {
    const t = extractFeatureTable(corpus as any);
    expect(t.length).toBe((corpus as any[]).length);
    for (const f of FEATURE_NAMES) expect(typeof t[0][f]).toBe('number');
  });
  it('splits data (r9) and chart (r10) features', () => {
    const { dataFeatures, chartFeatures } = extractFeatures(truncatedBar, [{ product: 'a', revenue: 1 }], []);
    expect(dataFeatures.n_fields).toBe(2);
    expect(chartFeatures.zero_baseline_ok).toBe(0);
  });
});

describe('tool_2 execute / modify', () => {
  it('flags a truncated bar chart and fixes it', async () => {
    const before = await executeSpec(truncatedBar);
    expect(before.error).toBeUndefined();
    expect(before.markCount).toBe(12);
    expect(before.scores.perCheck.zero_baseline).toBe(0);
    const fixed = applyFix(truncatedBar, { op: 'remove', path: 'encoding.y.scale' });
    expect((await executeSpec(fixed)).scores.perCheck.zero_baseline).toBe(1);
    expect(truncatedBar.encoding.y.scale).toBeDefined(); // r5_1 kept unchanged
  });
  it('swaps axes and rejects unsafe paths', () => {
    const s = applyFix(truncatedBar, { op: 'swap', path: 'encoding.x', value: 'encoding.y' });
    expect(s.encoding.y.field).toBe('product');
    expect(() => applyFix(truncatedBar, { op: 'set', path: '__proto__.x', value: 1 })).toThrow();
    expect(() => applyFix(truncatedBar, { op: 'set', path: 'data.url', value: 'x' })).toThrow();
  });
  it('reports a spec error instead of throwing', async () => {
    const r = await executeSpec({ data: { url: 'datasets/missing.json' }, mark: 'bar' });
    expect(r.error).toBeTruthy();
  });
});

describe('tool_3 compose / assign and tool_4 translate', () => {
  it('composes only the model-selected checks and grades', async () => {
    const combined = composeScores({ perCheck: { zero_baseline: 0.2, titling: 1 }, overall: 0.4 }, { perCheck: { zero_baseline: 0, titling: 0.6, aspect_ratio: 1 }, overall: 0.5 });
    expect(Object.keys(combined.perCheck)).toEqual(['zero_baseline', 'titling']);
    expect(combined.perCheck.zero_baseline).toBe(0.1);
    const v = assignVerdicts(combined);
    expect(v.perCheck.zero_baseline).toBe('fail');
    expect(v.perCheck.titling).toBe('pass');
    const report = await renderReport(truncatedBar, combined, v, 1);
    expect(report.svg).toContain('data-check="zero_baseline"');
    expect(report.svg).toContain('<image');
  });
});
