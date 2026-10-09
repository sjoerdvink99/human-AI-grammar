import { describe, expect, it } from 'vitest';
import { hungarian, assignCorrespondences } from '../shared/hungarian';
import { extractQueryGraph } from '../shared/extract';
import { selectMatches, EMPTY_CONSTRAINTS } from '../shared/filter';
import { perturbQuery, composeMatches } from '../shared/perturb';
import { pca2 } from '../shared/pca';
import { buildGraphDatabase } from '../server/dataset';
import { extractJson } from '../server/llm';
import type { Graph, QueryGraph } from '../shared/types';

const g: Graph = {
  id: 'g', scene: 'beach',
  nodes: [{ id: 0, label: 'sky', area: 0.3 }, { id: 1, label: 'water', area: 0.3 }, { id: 2, label: 'sand', area: 0.3 }, { id: 3, label: 'boat', area: 0.1 }],
  edges: [[0, 1], [1, 2], [1, 3]],
};

describe('tools', () => {
  it('hungarian finds the min-cost assignment', () => {
    expect(hungarian([[4, 1, 3], [2, 0, 5], [3, 2, 2]])).toEqual([1, 0, 2]);
  });
  it('assign maximises alignment scores one-to-one', () => {
    const c = assignCorrespondences(
      [{ graphId: 'g', queryNode: 0, targetNode: 5, score: 0.9 }, { graphId: 'g', queryNode: 1, targetNode: 5, score: 0.8 }, { graphId: 'g', queryNode: 1, targetNode: 6, score: 0.7 }],
      [0, 1], new Map([['g', [5, 6]]]),
    );
    expect(c.map((x) => [x.queryNode, x.targetNode])).toEqual([[0, 5], [1, 6]]);
  });
  it('extract takes the induced subgraph inside the lasso', () => {
    const pos = new Map([[0, { x: 0.1, y: 0.1 }], [1, { x: 0.5, y: 0.5 }], [2, { x: 0.9, y: 0.9 }], [3, { x: 0.6, y: 0.4 }]]);
    const q = extractQueryGraph(g, pos, [{ x: 0.3, y: 0.3 }, { x: 0.8, y: 0.3 }, { x: 0.8, y: 0.7 }, { x: 0.3, y: 0.7 }]);
    expect(q.nodes.map((n) => n.id)).toEqual([1, 3]);
    expect(q.edges).toEqual([[1, 3]]);
  });
  it('select applies attribute constraints', () => {
    const db = new Map([['g', g]]);
    const m = [{ graphId: 'g', confidence: 0.9 }];
    expect(selectMatches({ ...EMPTY_CONSTRAINTS, scenes: ['city'] }, m, db, [])).toHaveLength(0);
    expect(selectMatches({ ...EMPTY_CONSTRAINTS, requiredLabels: ['boat'] }, m, db, [])).toHaveLength(1);
    expect(selectMatches({ ...EMPTY_CONSTRAINTS, minMatchedArea: 0.2 }, m, db, [{ graphId: 'g', queryNode: 0, targetNode: 3, score: 1 }])).toHaveLength(0);
  });
  it('perturb relaxes the query and keeps history', () => {
    const q: QueryGraph = { sourceGraphId: 'g', nodes: g.nodes, edges: g.edges };
    const p1 = perturbQuery(q, 'drop_edge', 1)!;
    expect(p1.edges).toHaveLength(2);
    const p2 = perturbQuery(p1, 'relax_label', 2)!;
    expect(p2.nodes.filter((n) => n.label === '*')).toHaveLength(1);
    expect(p2.perturbations).toHaveLength(2);
    expect(perturbQuery({ ...q, nodes: g.nodes.slice(0, 2), edges: [[0, 1]] }, 'drop_node', 1)).toBeNull();
  });
  it('compose unions matches without duplicates', () => {
    expect(composeMatches([{ graphId: 'a', confidence: 1 }], [{ graphId: 'a', confidence: 1 }, { graphId: 'b', confidence: 0.5 }], 2))
      .toEqual([{ graphId: 'a', confidence: 1 }, { graphId: 'b', confidence: 0.5, round: 2 }]);
  });
  it('pca separates distinct clusters', () => {
    const p = pca2([[0, 0, 1], [0, 0.1, 1], [1, 1, 0], [1, 0.9, 0]]);
    expect(Math.sign(p[0][0])).toBe(Math.sign(p[1][0]));
    expect(Math.sign(p[0][0])).not.toBe(Math.sign(p[2][0]));
  });
  it('dataset is deterministic and well-formed', () => {
    const a = buildGraphDatabase(), b = buildGraphDatabase();
    expect(a).toEqual(b);
    expect(a).toHaveLength(40);
    for (const x of a) for (const [s, t] of x.edges) expect(s < x.nodes.length && t < x.nodes.length).toBe(true);
  });
  it('extractJson handles fenced output', () => {
    expect(extractJson('here:\n```json\n{"a":[1]}\n```')).toEqual({ a: [1] });
  });
});
