import { describe, expect, it, vi } from 'vitest';

const bad = { mark: 'bar', encoding: { y: { field: 'profit', type: 'quantitative' } } };
const good = { mark: 'bar', encoding: { y: { field: 'units', type: 'quantitative' } } };
const calls: string[] = [];
let repairResult: object = bad;
vi.mock('../server/steps', () => ({
  generateSpec: async () => { calls.push('generate'); return bad; },
  repairSpec: async (_s: unknown, _q: string, _spec: unknown, errorText: string) => { calls.push('repair:' + errorText); return repairResult; },
  regenerateSpec: async () => { calls.push('regenerate'); return good; },
}));

const { runChartProcess } = await import('../server/chart');
const dataset = { name: 't', columns: ['units'], rows: [{ units: 1 }] };
const summary = { name: 't', rowCount: 1, fields: [], enriched: true };

describe('process 2 → 6 → 7', () => {
  it('repairs (process 6) and regenerates (process 7) when validation keeps failing', async () => {
    const r = (await runChartProcess(dataset, summary, 'q')) as any;
    expect(calls[0]).toBe('generate');
    expect(calls[1]).toMatch(/repair:1\. Field "profit"/);
    expect(calls[2]).toBe('regenerate');
    expect(r.finalSpec).toEqual(good);
    expect(r.finalValidation.valid).toBe(true);
    expect(r.trace.map((t: any) => t.process)).toEqual([2, 2, 6, 6, 6, 7, 7]);
  });
  it('stops after a successful repair', async () => {
    calls.length = 0;
    repairResult = good;
    const r = (await runChartProcess(dataset, summary, 'q')) as any;
    expect(calls.map((c) => c.split(':')[0])).toEqual(['generate', 'repair']);
    expect(r.regenerate).toBeUndefined();
  });
});
