import { describe, expect, it } from 'vitest';
import { SAMPLE_CHARTS } from '../data/samples';
import type { Pt } from '../types';
import { classifySketch } from './classifySketch';
import { computeLayout } from './layout';
import { selectSubset } from './selectSubset';
import { selectFactTypes } from './selectFactTypes';
import { extractFacts } from './extractFacts';
import { translateFacts } from './translateFacts';
import { expandComparisons, extractComparisonFacts, translateComparisons } from './comparisons';
import { unsupportedNumbers } from './numbers';
import { _initialForTests as initial, _reducerForTests as reducer, cardIdsIn } from '../state/store';

const W = 680;
const H = 420;
const bar = SAMPLE_CHARTS.find((c) => c.id === 'revenue')!;
const multi = SAMPLE_CHARTS.find((c) => c.id === 'temperature')!;
const scatter = SAMPLE_CHARTS.find((c) => c.id === 'cars')!;

function circle(cx: number, cy: number, r: number): Pt[] {
  return Array.from({ length: 40 }, (_, i) => ({ x: cx + r * Math.cos((i / 39) * 2 * Math.PI), y: cy + r * Math.sin((i / 39) * 2 * Math.PI) }));
}

describe('process 1 tools', () => {
  it('classifies sketches', () => {
    expect(classifySketch([{ x: 10, y: 10 }])).toBe('point');
    expect(classifySketch(circle(100, 100, 40))).toBe('region');
    expect(classifySketch([{ x: 0, y: 100 }, { x: 100, y: 60 }, { x: 200, y: 10 }])).toBe('line');
  });

  it('point on a bar → single row with value/rank/difference facts', () => {
    const L = computeLayout(bar, W, H);
    const m = L.marks[11]; // Dec, the max
    const sub = selectSubset(bar, [{ x: m.cx, y: (m.y0 + m.y1) / 2 }], 'point', W, H);
    expect(sub.rows).toEqual([{ month: 'Dec', revenue: 97 }]);
    const types = selectFactTypes(bar, 'point', sub);
    expect(types).toContain('rank');
    const drafts = translateFacts(extractFacts(bar, sub, types));
    expect(drafts.join(' ')).toMatch(/Dec has the highest revenue of all 12/);
  });

  it('region around bars selects the enclosed bars', () => {
    const L = computeLayout(bar, W, H);
    const [a, b] = [L.marks[6], L.marks[7]]; // Jul, Aug
    const cx = (a.cx + b.cx) / 2;
    const sub = selectSubset(bar, circle(cx, (a.cy + a.y1) / 2, b.cx - cx + 15), 'region', W, H);
    expect(sub.rows.map((r) => r.month)).toEqual(['Jul', 'Aug']);
    const drafts = translateFacts(extractFacts(bar, sub, selectFactTypes(bar, 'region', sub)));
    expect(drafts.some((d) => d.includes('172'))).toBe(true); // 88 + 84
  });

  it('line on a multi-series chart follows the closest series', () => {
    const L = computeLayout(multi, W, H);
    const oslo = L.marks.filter((m) => multi.data[m.index].city === 'Oslo').slice(0, 6);
    const sub = selectSubset(multi, oslo.map((m) => ({ x: m.cx, y: m.cy + 2 })), 'line', W, H);
    expect(new Set(sub.rows.map((r) => r.city))).toEqual(new Set(['Oslo']));
    expect(sub.rows).toHaveLength(6);
    const types = selectFactTypes(multi, 'line', sub);
    expect(types).toContain('trend');
    const opts = expandComparisons(multi, sub);
    expect(opts.map((o) => o.kind)).toEqual(expect.arrayContaining(['rest', 'next', 'series']));
    const drafts = translateComparisons(extractComparisonFacts(multi, sub, opts), sub.rows.length);
    expect(drafts).toHaveLength(opts.length);
  });

  it('region on scatter yields correlation', () => {
    const L = computeLayout(scatter, W, H);
    const sub = selectSubset(scatter, circle(L.innerWidth / 2, L.innerHeight / 2, 400), 'region', W, H);
    expect(sub.rows.length).toBe(scatter.data.length);
    expect(selectFactTypes(scatter, 'region', sub)).toContain('correlation');
  });
});

describe('model output validation', () => {
  it('flags numbers that are not in the drafts', () => {
    const drafts = ['Dec has a revenue of 97.', 'It is 31.17 (47.3%) above the average of 65.8.'];
    expect(unsupportedNumbers('December revenue was 97, 47.3% above the 65.8 average.', drafts)).toEqual([]);
    expect(unsupportedNumbers('Revenue hit 1,200 in December.', drafts)).toEqual(['1200']);
  });
});

describe('store: hierarchy (processes 4, 5) and cards (process 6)', () => {
  it('groups, nests, moves and ungroups', () => {
    let s = initial('revenue');
    const mk = (id: string) => ({
      id, chartId: 'revenue', title: id, sketchId: `s-${id}`, sketchType: 'point' as const, text: '', drafts: [], facts: [], subsetIndices: [], comparisons: [], createdAt: 0,
    });
    for (const id of ['a', 'b', 'c']) s = reducer(s, { type: 'addCard', card: mk(id), sketch: { id: `s-${id}`, chartId: 'revenue', points: [], color: '#000' } });
    s = reducer(s, { type: 'toggleSelectCard', id: 'a' });
    s = reducer(s, { type: 'toggleSelectCard', id: 'b' });
    s = reducer(s, { type: 'groupSelected', title: 'G1' });
    expect(cardIdsIn(s.hierarchy)).toEqual(['a', 'b']);
    const g1 = s.hierarchy.children[0];
    if (g1.kind !== 'group') throw new Error();
    s = reducer(s, { type: 'moveNode', nodeKey: 'c:c', targetGroupId: g1.id, index: 0 });
    expect(cardIdsIn(s.hierarchy)).toEqual(['c', 'a', 'b']);
    s = reducer(s, { type: 'renameGroup', id: g1.id, title: 'Renamed' });
    expect((s.hierarchy.children[0] as typeof g1).title).toBe('Renamed');
    s = reducer(s, { type: 'deleteCard', id: 'a' });
    expect(cardIdsIn(s.hierarchy)).toEqual(['c', 'b']);
    expect(s.sketches.map((k) => k.id)).toEqual(['s-b', 's-c']);
    s = reducer(s, { type: 'ungroup', id: g1.id });
    expect(s.hierarchy.children.map((c) => c.kind)).toEqual(['card', 'card']);
  });
});
