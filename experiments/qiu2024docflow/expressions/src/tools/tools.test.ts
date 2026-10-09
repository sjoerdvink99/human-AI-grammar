import { describe, expect, it } from 'vitest';
import { extractJson } from '../../server/model';
import { nameCategories } from './categories';
import { composeFlow, flowDocuments } from './flow';
import { assignCategories } from './kmeans';
import { keywordMatch, matchTopK } from './match';
import { filterByThreshold, pointsInPolygon, rowsInCategories } from './select';
import type { Categorization, RefineOutput } from '../types';

describe('tool_2 match', () => {
  it('ranks by cosine and drops zero vectors', () => {
    const r = matchTopK([1, 0], [[0, 1], [1, 0], [0, 0], [1, 1]], [10, 11, 12, 13], 3);
    expect(r.rows).toEqual([11, 13, 10].filter((x) => x !== 10));
    expect(r.scores[0]).toBeCloseTo(1);
  });
});

describe('tool_1 keyword match', () => {
  it('counts hits case-insensitively and supports whole words', () => {
    const t = ['Energy costs', 'renewable energy energy', 'synergy'];
    expect(keywordMatch(t, 'energy', { caseSensitive: false, wholeWord: false })).toEqual({ rows: [0, 1, 2].slice(0, 2), hits: [1, 2] });
    expect(keywordMatch(t, 'ergy', { caseSensitive: false, wholeWord: true }).rows).toEqual([]);
  });
});

describe('tool_3 assign + tool_1 extract', () => {
  it('finds two obvious clusters and names them by most frequent answer', () => {
    const pts = [[1, 0], [0.98, 0.05], [0.99, 0.02], [0, 1], [0.03, 0.99]];
    const m = assignCategories(pts, 'auto');
    expect(new Set(m).size).toBe(2);
    expect(m[0]).toBe(0); // largest cluster first
    const { names } = nameCategories(['farmers', 'Farmers', 'growers', 'kids', 'children'], m);
    expect(names[0]).toBe('farmers');
  });
});

describe('selection tools', () => {
  it('threshold, categories, lasso', () => {
    expect(filterByThreshold([1, 2, 3], [0.9, 0.5, 0.2], 0.5).rows).toEqual([1, 2]);
    expect(rowsInCategories([5, 6, 7], [0, 1, 0], [0])).toEqual([5, 7]);
    expect(pointsInPolygon([[1, 1], [5, 5]], [[0, 0], [2, 0], [2, 2], [0, 2]])).toEqual([0]);
  });
});

describe('tool_1 compose (flow)', () => {
  it('builds category → nested links', () => {
    const cat: Categorization = { question: 'q', rows: [1, 2, 3, 4], answers: [], facets: [], answerEmbeddings: [], memberships: [0, 0, 1, 1], names: ['A', 'B'], topAnswers: [] };
    const refine = { ...cat, rows: [1], memberships: [0], names: ['A1'], chosen: [0], categoryRows: [1, 2], questionEmbedding: [], scores: [1] } as RefineOutput;
    const flow = composeFlow(cat, refine, { includeRoot: false, showUnselected: true, showNotRetrieved: true, minLink: 1 });
    expect(flow.links.map((l) => `${l.source}→${l.target}:${l.rows.length}`).sort()).toEqual(['c0→n0:1', 'c0→x:notretrieved:1', 'c1→x:unrefined:2']);
    expect(flowDocuments(flow, { type: 'node', id: 'c1' })).toEqual([3, 4]);
  });
});

describe('model output parsing', () => {
  it('extracts JSON from fenced replies', () => {
    expect(extractJson('```json\n{"a":[1]}\n```')).toEqual({ a: [1] });
    expect(extractJson('Sure: {"vectors":[[1,2]]}')).toEqual({ vectors: [[1, 2]] });
  });
});

describe('tool_2 match with a generic question', () => {
  it('falls back to aligned-embedding magnitude', () => {
    const r = matchTopK([0, 0], [[0.2, 0], [0, 0], [0.9, 0.5]], [1, 2, 3], 5);
    expect(r.rows).toEqual([3, 1]);
  });
});
