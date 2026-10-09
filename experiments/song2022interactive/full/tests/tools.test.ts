import { describe, expect, it } from 'vitest';
import { assignCorrespondences, buildOverview, composeMatches, extractQueryGraph, filterMatches, hungarianMax, isConnected, perturbQuery } from '../shared/tools';
import { runApproximateSearch } from '../src/approximate';
import type { Graph } from '../shared/types';

const g: Graph = {
  id: 'G1', category: 'aromatic',
  nodes: ['C', 'C', 'C', 'O', 'N'].map((label, i) => ({ id: String(i), label })),
  edges: [{ source: '0', target: '1' }, { source: '1', target: '2' }, { source: '2', target: '0' }, { source: '2', target: '3' }, { source: '0', target: '4' }],
};

describe('tool extract', () => {
  it('extracts the induced subgraph with attributes', () => {
    const q = extractQueryGraph(g, ['0', '1', '2', '3']);
    expect(q.nodes.map((n) => n.label)).toEqual(['C', 'C', 'C', 'O']);
    expect(q.edges).toHaveLength(4);
    expect(q.id).toBe('query(G1)');
    expect(isConnected(q)).toBe(true);
    expect(isConnected(extractQueryGraph(g, ['3', '4']))).toBe(false);
  });
});

describe('tool assign', () => {
  it('hungarian resolves conflicts to maximise total score', () => {
    expect(hungarianMax([[0.9, 0.8], [0.85, 0.1]])).toEqual([1, 0]);
    expect(hungarianMax([[1], [0.5]])).toEqual([0, -1]);
  });
  it('produces a one-to-one mapping per graph', () => {
    const q = extractQueryGraph(g, ['0', '1']);
    const corr = assignCorrespondences(
      [
        { graphId: 'X', queryNode: '0', targetNode: 'a', score: 0.9 },
        { graphId: 'X', queryNode: '1', targetNode: 'a', score: 0.8 },
        { graphId: 'X', queryNode: '1', targetNode: 'b', score: 0.5 },
      ],
      q,
    );
    expect(corr.map((c) => `${c.queryNode}->${c.targetNode}`).sort()).toEqual(['0->a', '1->b']);
  });
});

describe('tool select', () => {
  it('filters by category, labels and size', () => {
    const db = [g, { ...g, id: 'G2', category: 'fused', nodes: g.nodes.filter((n) => n.label !== 'N') }];
    const m = db.map((x) => ({ graphId: x.id, confidence: 1, rationale: '' }));
    expect(filterMatches(m, db, { categories: ['fused'], requiredLabels: [] }).map((x) => x.graphId)).toEqual(['G2']);
    expect(filterMatches(m, db, { categories: [], requiredLabels: [{ label: 'N', min: 1 }] }).map((x) => x.graphId)).toEqual(['G1']);
    expect(filterMatches(m, db, { categories: [], requiredLabels: [], minNodes: 5 }).map((x) => x.graphId)).toEqual(['G1']);
  });
});

describe('tool modify / compose / approximate loop', () => {
  it('removes a lowest-degree node', () => {
    const p = perturbQuery(extractQueryGraph(g, ['0', '1', '2', '3', '4']), 1)!;
    expect(p.removed).toBe('4');
    expect(p.graph.nodes).toHaveLength(4);
    expect(p.connected).toBe(true);
  });
  it('compose deduplicates and excludes exact matches', () => {
    const acc = composeMatches([], [{ graphId: 'A', confidence: 1, rationale: '' }, { graphId: 'B', confidence: 1, rationale: '' }], 1, 'q~1', new Set(['B']));
    expect(acc.map((m) => m.graphId)).toEqual(['A']);
    expect(composeMatches(acc, [{ graphId: 'A', confidence: 1, rationale: '' }], 2, 'q~2', new Set())).toHaveLength(1);
  });
  it('loops until max steps and accumulates matches', async () => {
    let calls = 0;
    const res = await runApproximateSearch({
      query: extractQueryGraph(g, ['0', '1', '2', '3', '4']),
      matchingIds: ['E'],
      maxSteps: 2,
      match: async () => [{ graphId: `M${++calls}`, confidence: 0.8, rationale: '' }, { graphId: 'E', confidence: 1, rationale: '' }],
      onStep: () => {},
    });
    expect(res.steps).toHaveLength(2);
    expect(res.approximateMatches.map((m) => [m.graphId, m.step])).toEqual([['M1', 1], ['M2', 2]]);
  });
  it('stops when the perturbed query becomes disconnected', async () => {
    const path: Graph = { id: 'query(P)', category: 'x', nodes: ['0', '1', '2', '3'].map((id) => ({ id, label: 'C' })),
      edges: [{ source: '1', target: '0' }, { source: '1', target: '2' }, { source: '1', target: '3' }] };
    // star: centre 1 has degree 3; leaves have degree 1, so removal keeps it connected until <= 2 nodes
    const res = await runApproximateSearch({ query: path, matchingIds: [], maxSteps: 5, match: async () => [], onStep: () => {} });
    expect(res.steps.length).toBeLessThanOrEqual(2);
  });
});

describe('tool translate (overview)', () => {
  it('projects embeddings and summarises statistics', () => {
    const o = buildOverview([g, { ...g, id: 'G2' }], { G1: [1, 2, 3], G2: [3, 2, 1] });
    expect(o.points).toHaveLength(2);
    expect(o.categoryCounts[0]).toEqual({ category: 'aromatic', count: 2 });
  });
});
