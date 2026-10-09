import { describe, expect, it } from 'vitest';
import { composePipeline, composeTransforms, executeTransforms, mergeIntoPipeline, selectActive, toggleStep } from '../web/src/tools/pipeline';

const data = {
  name: 't',
  columns: ['region', 'units'],
  rows: [
    { region: 'N', units: 5 },
    { region: 'S', units: 10 },
    { region: 'N', units: 20 },
  ],
};

describe('pipeline tools', () => {
  it('executes filter + aggregate with the Vega runtime (tool_4 execute)', async () => {
    const out = await executeTransforms(data, [
      { filter: 'datum.units > 6' },
      { aggregate: [{ op: 'sum', field: 'units', as: 'total' }], groupby: ['region'] },
    ]);
    expect(out.rows).toEqual([{ region: 'S', total: 10 }, { region: 'N', total: 20 }]);
    expect(out.columns).toEqual(['region', 'total']);
  });

  it('merges steps per widget in place and selects enabled steps', () => {
    let p = composePipeline([{ filter: 'a' }], 'w1');
    p = mergeIntoPipeline(p, [{ filter: 'b' }], 'w2');
    p = mergeIntoPipeline(p, [{ filter: 'a2' }], 'w1');
    expect(composeTransforms(p)).toEqual([{ filter: 'a2' }, { filter: 'b' }]);
    p = mergeIntoPipeline(p, [], 'w1');
    expect(composeTransforms(p)).toEqual([{ filter: 'b' }]);
    p = toggleStep(p, p.steps[0].id);
    expect(selectActive(p)).toEqual([]);
  });
});
