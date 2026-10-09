import { describe, expect, it } from 'vitest';
import { topK, cosine } from '../server/tools/vector';
import { pca2d, scaleToCanvas } from '../server/tools/projection';
import { clusterPositions, kmeans } from '../server/tools/clustering';
import { selectCommunityPrompts, FILTER } from '../server/processes/corpus';
import { buildRows } from '../scripts/build-diffusiondb';
import { extractClusterModifiers } from '../server/processes/organize';
import { composeImageModifiers, checkIntegrated, composeIntegrationQuery } from '../server/processes/refine';
import { checkSuggestions, composeHistory } from '../server/processes/subject';
import { checkStyled } from '../server/processes/style';
import { parseJsonObject } from '../server/providers/llm';
import { placeNew, reducer, initialState } from '../client/src/store';

describe('tool_2 cosine retrieval', () => {
  it('ranks by cosine similarity', () => {
    const r = topK([1, 0], ['a', 'b', 'c'], [[0, 1], [1, 0.1], [0.5, 0.5]], 2);
    expect(r.map((x) => x.item)).toEqual(['b', 'c']);
    expect(cosine([1, 0], [2, 0])).toBeCloseTo(1);
  });
});

describe('tool_3 PCA + tool_1 scaling', () => {
  it('projects collinear points onto a line, preserving order', () => {
    const pts = pca2d([[0, 0, 0], [1, 1, 1], [2, 2, 2], [3, 3, 3]]);
    const xs = pts.map((p) => p[0]);
    const sorted = [...xs].sort((a, b) => a - b);
    expect(xs.join() === sorted.join() || xs.join() === [...sorted].reverse().join()).toBe(true);
    pts.forEach((p) => expect(Math.abs(p[1])).toBeLessThan(1e-6));
  });
  it('scales into [-spread, spread]', () => {
    const s = scaleToCanvas([[0.1, -0.2], [0.05, 0.2]], 100);
    expect(Math.max(...s.flat().map(Math.abs))).toBeCloseTo(100);
  });
});

describe('tool_4 clustering', () => {
  it('separates two obvious groups', () => {
    const pts: [number, number][] = [[0, 0], [1, 0], [0, 1], [100, 100], [101, 100], [100, 101]];
    const a = kmeans(pts, 2);
    expect(a[0]).toBe(a[1]);
    expect(a[0]).not.toBe(a[3]);
    expect(clusterPositions(pts).k).toBe(2);
  });
});

describe('process 4 corpus filter', () => {
  it('drops unsafe prompts and prompts with too few modifiers', () => {
    const rows = buildRows(500);
    const kept = selectCommunityPrompts(rows);
    expect(kept.length).toBeGreaterThan(50);
    expect(kept.length).toBeLessThan(rows.length);
    for (const p of kept) expect(p.split(',').length - 1).toBeGreaterThanOrEqual(FILTER.minModifiers);
  });
});

describe('process 13 cluster modifier extraction', () => {
  it('finds frequent and unique modifiers per cluster', () => {
    const sets = [
      { imageId: 'a', caption: '', modifiers: ['watercolor', 'pastel colors'] },
      { imageId: 'b', caption: '', modifiers: ['watercolor', 'dreamy'] },
      { imageId: 'c', caption: '', modifiers: ['oil painting', 'dreamy'] },
    ];
    const { clusterModifierSets, uniqueClusterModifierSets } = extractClusterModifiers(sets, { a: 0, b: 0, c: 1 });
    expect(clusterModifierSets[0].modifiers[0]).toEqual({ modifier: 'watercolor', count: 2 });
    expect(uniqueClusterModifierSets[0].modifiers.map((m) => m.modifier)).not.toContain('dreamy');
    expect(uniqueClusterModifierSets[1].modifiers.map((m) => m.modifier)).toEqual(['oil painting']);
  });
});

describe('model output validation', () => {
  it('requires three suggestions', () => {
    expect(() => checkSuggestions({ suggestions: ['a', 'b'] })).toThrow();
    expect(checkSuggestions({ suggestions: ['a.', 'b', 'c', 'd'] })).toEqual(['a', 'b', 'c']);
  });
  it('keeps the subject first in styled prompts', () => {
    expect(checkStyled('a red fox')({ prompt: 'a crimson fox, watercolor, dreamy' })).toBe('a red fox, watercolor, dreamy');
  });
  it('parses fenced JSON', () => {
    expect(parseJsonObject('```json\n{"prompt":"x"}\n```')).toEqual({ prompt: 'x' });
    expect(checkIntegrated({ prompt: ' x  y ' })).toBe('x y');
  });
  it('composes history and integration query', () => {
    expect(composeHistory([], 'q', ['a', 'b', 'c'])).toHaveLength(2);
    expect(composeIntegrationQuery('p', 'm')).toContain('Modifier: m');
  });
  it('filters modifiers already in the prompt', () => {
    expect(composeImageModifiers(['watercolor', 'by Claude Monet', 'dreamy'], 'fox, watercolor, Claude Monet')).toEqual(['dreamy']);
  });
});

describe('client store', () => {
  it('puts the first subject suggestion in the editor and keeps prompt versions', () => {
    let s = reducer(initialState, { type: 'subjectSuggestions', subjectSuggestions: ['x', 'y', 'z'], subjectHistory: [], instruction: 'fox', reset: true });
    expect(s.imagePrompt).toBe('x');
    s = reducer(s, { type: 'setImagePrompt', imagePrompt: 'x, watercolor', keepVersion: true });
    s = reducer(s, { type: 'undoImagePrompt' });
    expect(s.imagePrompt).toBe('x');
  });
  it('places new images without overlapping existing ones', () => {
    const l = placeNew({ a: { x: 0, y: 0 } }, ['b', 'c'], 1);
    expect(l.b.y).toBeGreaterThan(0);
    expect(l.c.x).toBeGreaterThan(l.b.x);
  });
});
