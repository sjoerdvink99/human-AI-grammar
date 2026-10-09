import { describe, it, expect } from 'vitest';
import { matchKnowledge, applySelection } from '../server/tools.ts';
import { FINANCIAL_KNOWLEDGE } from '../server/knowledge.ts';
import { matchDataset } from '../server/datasets.ts';
import { sanitizeSvg, validateGrid, validateScript } from '../server/validate.ts';
import { estimateWordTimings } from '../server/tts.ts';
import { extractRegions, selectNarrativeLayout, selectAnnotationLayout, saliencyIn } from '../client/src/tools/layout.ts';
import { composeVideo } from '../client/src/tools/compose.ts';
import { parseCsv } from '../client/src/tools/csv.ts';
import { checkSpec } from '../client/src/tools/vega.ts';
import type { Script } from '../shared/types.ts';

const script: Script = { title: 'Rates', sections: [{ id: 's1', heading: 'Fed hikes', narration: 'The Federal Reserve raised interest rates to fight inflation.', attribute: 'event', data_entities: ['federal funds rate'], visual_cue: '' }] };

describe('tool_1 match', () => {
  it('matches chunks to relevant knowledge', () => {
    const [m] = matchKnowledge(['The Fed raised the federal funds rate again'], FINANCIAL_KNOWLEDGE);
    expect(m.entries[0].term).toMatch(/Federal funds rate|Rate hike|Interest rate/);
  });
});

describe('tool_2 match', () => {
  it('picks the dataset named by the script and filters the time range', () => {
    const t = matchDataset(script, { start: '2022-01', end: '2022-12' });
    expect(t.rows[0].series).toBe('Federal funds rate');
    expect(t.rows).toHaveLength(12);
  });
});

describe('model_1 select application', () => {
  it('applies a selection to an uploaded table', () => {
    const table = parseCsv('date,country,cpi\n2022-01,US,7.5\n2022-02,US,7.9\n2022-01,DE,5.1\n2019-01,US,1.6\n');
    const out = applySelection(table, { x: 'date', y: ['cpi'], filters: [{ column: 'country', values: ['US'] }], dateColumn: 'date' }, { start: '2020-01', end: '' });
    expect(out.rows).toEqual([{ date: '2022-01', series: 'cpi', value: 7.5 }, { date: '2022-02', series: 'cpi', value: 7.9 }]);
  });
});

describe('validation', () => {
  it('sanitizes SVG', () => {
    const s = sanitizeSvg('junk <svg width="10"><script>x()</script><rect onclick="x()" href="http://e"/></svg> junk', 10, 10);
    expect(s).not.toMatch(/script|onclick|http:\/\/e/);
    expect(s).toMatch(/^<svg xmlns=.* viewBox="0 0 10 10"/);
  });
  it('normalizes grids and scripts', () => {
    expect(validateGrid([[0.8, 0.4]], 2, 2)).toEqual([[1, 0.5], [0, 0]]);
    expect(validateScript({ title: '', sections: [{ ...script.sections[0], attribute: 'nope' as never }] }).sections[0]).toMatchObject({ id: 's1', attribute: 'background' });
  });
});

describe('tool_4 word timings', () => {
  it('covers the duration', () => {
    const w = estimateWordTimings('Rates rose sharply.', 3);
    expect(w).toHaveLength(3);
    expect(w[2].end).toBeCloseTo(3, 2);
  });
});

describe('tool_6', () => {
  const grid = [[1, 1, 0, 0], [1, 1, 0, 0], [0, 0, 0, 0]];
  it('extracts salient regions', () => {
    expect(extractRegions(grid)).toEqual([{ x: 0, y: 0, w: 0.5, h: 2 / 3 }]);
  });
  it('places narrative text away from salient content', () => {
    const l = selectNarrativeLayout(grid, extractRegions(grid), 100);
    expect(saliencyIn(grid, l.textBox)).toBeLessThan(0.1);
  });
  it('places annotations near but not on the target', () => {
    const l = selectAnnotationLayout(grid, { x: 0.7, y: 0.6, w: 0.05, h: 0.1 }, 20);
    expect(l.anchor).not.toBeNull();
    expect(l.textBox.y + l.textBox.h <= 0.6 || l.textBox.y >= 0.7 || l.textBox.x + l.textBox.w <= 0.7 || l.textBox.x >= 0.75).toBe(true);
  });
});

describe('tool_3 evaluate', () => {
  const data = { columns: ['date', 'value'], rows: [{ date: '2020-01', value: 1 }] };
  it('accepts valid and rejects unknown fields', () => {
    expect(checkSpec({ mark: 'line', encoding: { x: { field: 'date', type: 'temporal' }, y: { field: 'value', type: 'quantitative' } } }, data).verdict).toBe('valid');
    expect(checkSpec({ mark: 'line', encoding: { x: { field: 'nope', type: 'temporal' } } }, data).verdict).toBe('invalid');
  });
});

describe('tool_7 compose video', () => {
  it('orders clips by section, narrative first', () => {
    const lay = { textBox: { x: 0, y: 0, w: 1, h: 1 }, anchor: null };
    const v = composeVideo(
      [{ kind: 'narrative', id: 'n2', sectionId: 's2', svg: '', text: '', layout: lay, duration: 1 }, { kind: 'narrative', id: 'n1', sectionId: 's1', svg: '', text: '', layout: lay, duration: 1 }],
      [{ kind: 'visualization', id: 'v1', sectionId: 's1', planId: 'a1', text: '', layout: lay, duration: 1, audioUrl: null, words: [] }],
      ['s1', 's2'],
    );
    expect(v.map((c) => c.id)).toEqual(['n1', 'v1', 'n2']);
  });
});
