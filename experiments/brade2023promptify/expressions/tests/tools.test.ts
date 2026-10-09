import { describe, expect, it } from 'vitest';
import { convexHull, kmeans, kmeansAuto, layoutFromProjection, pca2d, scaleLayout, topKCosine } from '../shared/geometry';
import { composeImageModifiers, composeImageModifierSets, extractClusterModifierSets, extractForCluster } from '../shared/modifiers';
import { validateAxisVector, AXIS_COUNT } from '../shared/axes';
import { sanitizeSvg } from '../server/svg';
import { parseCsv, selectCommunityPrompts } from '../server/community';
import { composeStyleQueries, composeSteeredSubjectQuery, composeSubjectQuery, composeIntegrationQuery } from '../server/tools';

describe('tool_2 match', () => {
  it('ranks the most similar vectors first', () => {
    const corpus = [[10, 0, 0], [0, 10, 0], [0, 0, 10], [9, 1, 0]];
    const hits = topKCosine([10, 0, 0], corpus, 2);
    expect(hits.map((h) => h.index).sort()).toEqual([0, 3]);
  });
});

describe('tool_3 translate / tool_1 modify', () => {
  it('projects separated groups apart and removes overlaps', () => {
    const v = [[0, 0, 0], [0.1, 0, 0], [10, 10, 0], [10, 10.1, 0]];
    const p = pca2d(v);
    expect(Math.abs(p[0].x - p[2].x)).toBeGreaterThan(Math.abs(p[0].x - p[1].x));
    const laid = layoutFromProjection(p, { width: 1000, height: 800, size: 100 });
    for (let i = 0; i < laid.length; i++)
      for (let j = i + 1; j < laid.length; j++)
        expect(Math.hypot(laid[i].x - laid[j].x, laid[i].y - laid[j].y)).toBeGreaterThan(99);
  });
  it('scales around a centre', () => {
    expect(scaleLayout([{ x: 0, y: 0 }, { x: 10, y: 0 }], 2)).toEqual([{ x: -5, y: 0 }, { x: 15, y: 0 }]);
    expect(scaleLayout([{ x: 10, y: 10 }], 3, { x: 0, y: 0 })).toEqual([{ x: 30, y: 30 }]);
  });
  it('computes a convex hull', () => {
    const h = convexHull([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }, { x: 0.5, y: 0.5 }]);
    expect(h).toHaveLength(4);
  });
});

describe('tool_4 assign', () => {
  it('separates obvious clusters', () => {
    const v = [[0, 0], [0, 1], [1, 0], [20, 20], [20, 21], [21, 20]];
    const a = kmeans(v, 2);
    expect(a[0]).toBe(a[1]);
    expect(a[0]).not.toBe(a[3]);
    expect(kmeansAuto(v).slice(0, 3).every((x) => x === kmeansAuto(v)[0])).toBe(true);
  });
  it('puts very small sets in one cluster', () => {
    expect(kmeansAuto([[0], [5], [10]])).toEqual([0, 0, 0]);
  });
});

describe('modifier compose / extract', () => {
  it('drops keywords already in the prompt', () => {
    expect(composeImageModifiers(['watercolor', 'fog', 'Fog', 'cinematic'], 'a fox, watercolor')).toEqual(['fog', 'cinematic']);
  });
  it('extracts common and unique cluster keywords', () => {
    const sets = composeImageModifierSets(['a', 'b', 'c'], { a: 0, b: 0, c: 1 }, { a: ['fog', 'neon'], b: ['fog', 'night'], c: ['neon', 'sunset'] });
    const { clusterModifierSets, uniqueClusterModifierSets } = extractClusterModifierSets(sets);
    expect(clusterModifierSets[0].modifiers[0]).toBe('fog');
    expect(uniqueClusterModifierSets[0].modifiers).toEqual(['fog', 'night']);
    expect(uniqueClusterModifierSets[1].modifiers).toEqual(['sunset']);
    const r = extractForCluster(0, clusterModifierSets, uniqueClusterModifierSets, 'something with fog');
    expect(r.uniqueClusterModifiers).toEqual(['night']);
  });
});

describe('validation of generative outputs', () => {
  it('sanitises svg', () => {
    const s = sanitizeSvg('```svg\n<svg viewBox="0 0 10 10" onload="x()"><script>alert(1)</script><image href="http://evil/x.png"/><rect/></svg>\n```');
    expect(s).not.toMatch(/script|onload|evil/);
    expect(s).toMatch(/^<svg xmlns=/);
    expect(() => sanitizeSvg('not an image')).toThrow();
  });
  it('validates axis vectors', () => {
    expect(validateAxisVector(new Array(AXIS_COUNT).fill(12))[0]).toBe(10);
    expect(() => validateAxisVector([1, 2])).toThrow();
  });
});

describe('P4 tool_1 select and compose steps', () => {
  it('parses csv and dedupes prompts', () => {
    const rows = parseCsv('prompt,seed\n"a, b ""quoted"" long enough prompt",1\n"",2\n"a, b ""quoted"" long enough prompt",3\n');
    expect(rows).toHaveLength(3);
    expect(selectCommunityPrompts(rows)).toEqual(['a, b "quoted" long enough prompt']);
  });
  it('builds queries from the preceding state only', () => {
    expect(composeSubjectQuery('a fox')).toContain('"a fox"');
    expect(composeSteeredSubjectQuery({ atomicSubject: 'fox', subjectPrompt: 'p', subjectSuggestions: ['p'], steeringInstruction: ' cuter ' }).steering).toBe('cuter');
    const qs = composeStyleQueries({ subjectPrompt: 'a fox', atomicStyle: 'ink', retrievedExamples: ['e1', 'e2', 'e3'], count: 4 });
    expect(qs).toHaveLength(4);
    expect(qs[1]).toContain('e3');
    expect(composeIntegrationQuery('a fox', 'fog', [{ prompt: 'x', modifier: 'y', result: 'z' }])).toContain('Keyword: fog');
  });
});
