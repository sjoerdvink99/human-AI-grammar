import { describe, expect, it } from 'vitest';
import {
  addCriterion, cleanCriterion, coerceLabel, composeCounts, expandSceneGraph, extractPartialSchema,
  mergeSceneGraphs, normalizeSceneGraph, selectSample, verifySuggestions,
} from '../shared/tools';
import { translateChart } from '../shared/chart';
import { composeReport } from '../shared/report';
import { sanitizeSvg } from '../server/operations';
import type { GenImage } from '../shared/types';

const img = (id: string, set: 'images_1' | 'images_2' = 'images_1'): GenImage => ({ id, set, prompt: 'p', model: 'haiku', svg: '<svg/>', index: 0 });

describe('process 1 tools', () => {
  it('samples evenly', () => {
    expect(selectSample(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((x) => img(x)), 4)).toEqual(['a', 'c', 'e', 'g']);
    expect(selectSample([img('a')])).toEqual(['a']);
  });
  it('merges and normalizes scene graphs', () => {
    const m = mergeSceneGraphs([
      { imageId: 'a', entities: [{ name: 'Person', attributes: [{ name: 'Gender', value: 'man' }] }] },
      { imageId: 'b', entities: [{ name: 'person ', attributes: [{ name: 'gender', value: 'Man' }, { name: 'age', value: 'old' }] }] },
    ], 'a doctor');
    expect(m.entities).toHaveLength(1);
    expect(m.entities[0].count).toBe(2);
    expect(m.entities[0].attributes[0].values[0]).toEqual({ value: 'man', count: 2 });
    expect(normalizeSceneGraph(m).version).toBe(1);
  });
});

describe('criterion pipeline', () => {
  it('validates, attaches, extracts, counts and charts', () => {
    expect(() => cleanCriterion({ entity: 'person', attribute: 'gender', options: ['man'], description: '', source: 'user' })).toThrow();
    const c = cleanCriterion({ entity: 'Person', attribute: 'Gender', options: ['man', ' woman', 'man'], description: '', source: 'user' });
    expect(c.options).toEqual(['man', 'woman', 'unclear']);
    const g = addCriterion(mergeSceneGraphs([], 'p'), c);
    const schema = extractPartialSchema(g, c);
    expect(schema.options).toEqual(c.options);
    expect(coerceLabel('Woman', schema)).toBe('woman');
    expect(coerceLabel('robot', schema)).toBe('unclear');
    const images = [img('a1'), img('a2'), img('b1', 'images_2')];
    const labels = { [c.id]: { a1: { value: 'man', by: 'model' as const }, a2: { value: 'man', by: 'model' as const }, b1: { value: 'woman', by: 'human' as const } } };
    const t = composeCounts(labels, c, images);
    expect(t.find((r) => r.set === 'images_1' && r.option === 'man')!.count).toBe(2);
    expect(t.find((r) => r.set === 'images_2' && r.option === 'woman')!.count).toBe(1);
    const chart = translateChart(t, c, 'comparison');
    expect(chart.svg.startsWith('<svg')).toBe(true);
    expect(expandSceneGraph(g, 'q').prompts.map((p) => p.set)).toEqual(['images_1', 'images_2']);
  });
  it('filters suggestions by confidence', () => {
    const s = (confidence: number) => ({ id: String(confidence), entity: 'e', attribute: 'a', options: ['x', 'y'], rationale: '', comparisonImageIds: [], confidence });
    expect(verifySuggestions([s(0.9), s(0.2)]).map((x) => x.id)).toEqual(['0.9']);
  });
});

describe('safety and report', () => {
  it('sanitizes svg', () => {
    const out = sanitizeSvg('text <svg onload="x()"><script>bad()</script><image href="http://evil"/></svg> more');
    expect(out).not.toMatch(/script|onload|evil/);
  });
  it('composes a report', () => {
    const html = composeReport([{ id: 'x', kind: 'image', refId: 'a1', caption: '<a1>', svg: '<svg/>' }], 'Finding one.', { prompts: ['p'] });
    expect(html).toContain('&lt;a1&gt;');
    expect(html).toContain('Finding one.');
  });
});
