import { describe, expect, it } from 'vitest';
import {
  applyGraphEdit,
  coerceLabel,
  composeGraphs,
  composeTable,
  expandGraphWithSet,
  extractDimension,
  filterCandidates,
  normalizeGraph,
  selectSample,
} from '../shared/tools';
import { tableToChart } from '../shared/chart';
import { composeReport } from '../shared/report';
import { sanitizeSvg } from '../server/prompts';
import { parseJsonLoose } from '../server/model';
import { OTHER_VALUE } from '../shared/types';

const images = Array.from({ length: 10 }, (_, i) => ({ id: `set1-${i + 1}`, svg: '<svg/>' }));

function sampleGraph() {
  const merged = composeGraphs(
    [
      { imageId: 'set1-1', dimensions: [{ name: 'Gender', value: 'Woman' }, { name: 'setting', value: 'hospital' }] },
      { imageId: 'set1-2', dimensions: [{ name: 'gender ', value: 'woman' }, { name: 'Setting', value: 'clinic' }] },
      { imageId: 'set1-3', dimensions: [{ name: 'gender', value: 'man' }] },
    ],
    'a nurse',
    'set1',
  );
  return normalizeGraph(merged);
}

describe('P1 tools', () => {
  it('selectSample picks an evenly spaced subset', () => {
    expect(selectSample(images, 4)).toEqual(['set1-1', 'set1-3', 'set1-6', 'set1-8']);
    expect(selectSample(images.slice(0, 3), 6)).toHaveLength(3);
  });
  it('compose + normalize merge dimensions and values case-insensitively', () => {
    const g = sampleGraph();
    expect(g.version).toBe(1);
    expect(g.dimensions.map((d) => d.name)).toEqual(['gender', 'setting']);
    expect(g.dimensions[0].values.map((v) => v.name)).toEqual(['woman', 'man']);
  });
});

describe('graph edits (P2/P4/P6)', () => {
  it('adds a dimension and bumps the version', () => {
    const g = sampleGraph();
    const { graph, dimensionId } = applyGraphEdit(g, { op: 'add_dimension', name: 'Age', values: ['young', 'old', 'Young'] });
    expect(graph.version).toBe(2);
    expect(extractDimension(graph, dimensionId).values.map((v) => v.name)).toEqual(['young', 'old']);
    expect(g.dimensions).toHaveLength(2); // earlier version untouched
  });
  it('rejects a dimension with fewer than two values', () => {
    expect(() => applyGraphEdit(sampleGraph(), { op: 'add_dimension', name: 'x', values: ['a'] })).toThrow();
  });
  it('expand adds the new set', () => {
    const g = expandGraphWithSet(sampleGraph(), { id: 'set2', prompt: 'a male nurse' });
    expect(g.sets.map((s) => s.id)).toEqual(['set1', 'set2']);
  });
});

describe('labels, table and chart', () => {
  it('coerceLabel enforces the value set', () => {
    const dim = { values: [{ name: 'woman' }, { name: 'man' }] };
    expect(coerceLabel(' Woman ', dim)).toBe('woman');
    expect(coerceLabel('robot', dim)).toBe(OTHER_VALUE);
  });
  it('composeTable counts per group and the chart renders', () => {
    const g = sampleGraph();
    const gender = g.dimensions[0];
    const labels = {
      [gender.id]: {
        'set1-1': { value: 'woman', source: 'model' as const },
        'set1-2': { value: 'woman', source: 'human' as const },
        'set1-3': { value: OTHER_VALUE, source: 'model' as const },
      },
    };
    const t = composeTable([gender], labels, [{ id: 'set1', imageIds: ['set1-1', 'set1-2', 'set1-3'] }]);
    expect(t.rows).toEqual([
      { dimension: 'gender', value: 'woman', counts: { set1: 2 } },
      { dimension: 'gender', value: 'man', counts: { set1: 0 } },
      { dimension: 'gender', value: OTHER_VALUE, counts: { set1: 1 } },
    ]);
    const svg = tableToChart(t, { title: 'gender <test>', groupTotals: { set1: 3 } });
    expect(svg).toMatch(/^<svg/);
    expect(svg).toContain('gender &lt;test&gt;');
  });
  it('filterCandidates keeps scored, novel candidates', () => {
    const g = sampleGraph();
    const c = (name: string, score: number) => ({ name, description: '', values: ['a', 'b'], rationale: '', evidenceImageIds: [], score });
    expect(filterCandidates([c('age', 0.8), c('Gender', 0.9), c('mood', 0.2)], g).map((x) => x.name)).toEqual(['age']);
  });
});

describe('model output handling', () => {
  it('sanitizeSvg strips scripts and handlers', () => {
    const out = sanitizeSvg('Here: <svg viewBox="0 0 1 1"><script>x()</script><rect onclick="y()" href="http://e"/></svg> done');
    expect(out).not.toContain('script');
    expect(out).not.toContain('onclick');
    expect(out).toContain('xmlns');
  });
  it('parseJsonLoose reads fenced JSON', () => {
    expect(parseJsonLoose('```json\n{"a":1}\n```')).toEqual({ a: 1 });
  });
  it('composeReport embeds note and figures', () => {
    const html = composeReport({ title: 'T', note: 'one\n\ntwo', items: [{ kind: 'image', caption: 'c', svg: '<svg/>' }], prompts: ['p'] });
    expect(html).toContain('<p>one</p>');
    expect(html).toContain('data:image/svg+xml');
  });
});
