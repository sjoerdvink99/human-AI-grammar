import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignAlignment, composeResults, extractQuery, filterMatches, growQuery, initialComposed, projectEmbeddings } from '../shared/tools.ts';
import { generateCollection } from '../server/collection.ts';
import type { Graph } from '../shared/types.ts';

const g: Graph = {
  id: 'g', name: 'tri', family: 'x',
  nodes: [{ id: 'a', label: 'C' }, { id: 'b', label: 'O' }, { id: 'c', label: 'N' }],
  edges: [['a', 'b'], ['b', 'c']],
};

test('collection is deterministic and well-formed', () => {
  const a = generateCollection();
  assert.deepEqual(a, generateCollection());
  for (const x of a) for (const [u, v] of x.edges) assert.ok(x.nodes.some((n) => n.id === u) && x.nodes.some((n) => n.id === v));
});

test('extractQuery takes the induced subgraph inside the rectangle', () => {
  const q = extractQuery(g, { a: { x: 0.1, y: 0.1 }, b: { x: 0.2, y: 0.2 }, c: { x: 0.9, y: 0.9 } }, { x0: 0, y0: 0, x1: 0.5, y1: 0.5 });
  assert.equal(q.nodes.length, 2);
  assert.deepEqual(q.edges, [['q0', 'q1']]);
  assert.equal(q.nodes[1].source?.nodeId, 'b');
});

test('assignAlignment is one-to-one and maximises total score', () => {
  const r = assignAlignment([
    { graphId: 'g', queryNode: 'q0', targetNode: 'a', score: 0.9 },
    { graphId: 'g', queryNode: 'q0', targetNode: 'b', score: 0.8 },
    { graphId: 'g', queryNode: 'q1', targetNode: 'a', score: 0.85 },
  ]);
  assert.deepEqual(r.map((x) => `${x.queryNode}>${x.targetNode}`).sort(), ['q0>b', 'q1>a']);
});

test('filterMatches applies every field', () => {
  assert.equal(filterMatches({ minNodes: 0, maxNodes: 9, mustContainLabel: 'O', nameContains: 'tr' }, [g]).length, 1);
  assert.equal(filterMatches({ minNodes: 4, maxNodes: 9, mustContainLabel: '', nameContains: '' }, [g]).length, 0);
});

test('growQuery adds one node and edge; compose intersects', () => {
  const q = growQuery({ nodes: [{ id: 'q0', label: 'C' }, { id: 'q1', label: 'C' }], edges: [['q0', 'q1']] }, 'O', 1);
  assert.equal(q.nodes.length, 3);
  assert.equal(q.edges.length, 2);
  const c = composeResults(initialComposed([g, { ...g, id: 'h' }]), ['h'], 1);
  assert.deepEqual(c.graphs.map((x) => x.id), ['h']);
  assert.equal(c.survivedRound.h, 1);
  assert.equal(c.survivedRound.g, 0);
});

test('projectEmbeddings returns one point per graph', () => {
  const p = projectEmbeddings([{ graphId: 'a', vector: [0, 1, 0] }, { graphId: 'b', vector: [1, 0, 0] }, { graphId: 'c', vector: [1, 1, 1] }]);
  assert.equal(p.length, 3);
  assert.ok(p.every((x) => Number.isFinite(x.x) && Number.isFinite(x.y)));
});
