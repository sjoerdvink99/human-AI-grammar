// tool_1 compose (P1, P4): deterministic graph operations on the workflow graph.
import type { CandidateStep, DecomposeOutput, Edge, StepNode, VersionRecord, WorkflowGraph } from '../../shared/types.ts';

/** r5 — proposal graph from the decomposition. */
export function proposalGraph(d: DecomposeOutput, columns: string[]): { nodes: StepNode[]; edges: Edge[]; columns: string[] } {
  return {
    nodes: d.steps.map((s) => ({ id: s.id, title: s.title })),
    edges: d.steps.flatMap((s) => s.depends_on.map((from) => ({ from, to: s.id }))),
    columns,
  };
}

const now = () => new Date().toISOString();
let counter = 0;
export const newVersionId = () => `v${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Create a graph version, appending its snapshot to the embedded history. */
export function withVersion(base: { nodes: StepNode[]; edges: Edge[]; columns: string[] }, history: VersionRecord[], parent: string | null, label: string): WorkflowGraph {
  const id = newVersionId();
  const rec: VersionRecord = { id, parent, label, createdAt: now(), nodes: base.nodes, edges: base.edges };
  return { nodes: base.nodes, edges: base.edges, columns: base.columns, version: id, history: [...history, rec] };
}

/** P1: r5 + r7 → r8. Keep the selected nodes; a dependency on a removed node is rewired to that node's own kept ancestors. */
export function composeSubgraph(r5: { nodes: StepNode[]; edges: Edge[]; columns: string[] }, selectedIds: string[]): WorkflowGraph {
  const keep = new Set(selectedIds);
  const parents = (id: string) => r5.edges.filter((e) => e.to === id).map((e) => e.from);
  const keptAncestors = (id: string, seen = new Set<string>()): string[] =>
    parents(id).flatMap((p) => {
      if (seen.has(p)) return [];
      seen.add(p);
      return keep.has(p) ? [p] : keptAncestors(p, seen);
    });
  const nodes = r5.nodes.filter((n) => keep.has(n.id));
  const edgeSet = new Set<string>();
  const edges: Edge[] = [];
  for (const n of nodes)
    for (const a of keptAncestors(n.id)) {
      const k = `${a}->${n.id}`;
      if (!edgeSet.has(k)) { edgeSet.add(k); edges.push({ from: a, to: n.id }); }
    }
  return withVersion({ nodes, edges, columns: r5.columns }, [], null, 'Initial workflow');
}

export function slug(title: string, taken: Set<string>): string {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'step';
  let id = /^[a-z]/.test(base) ? base : `s_${base}`;
  let i = 2;
  while (taken.has(id)) id = `${base}_${i++}`;
  return id;
}

/** P4: r8 + r19 → r8_2 — insert the chosen candidate as a new node. */
export function insertStep(r8: WorkflowGraph, c: CandidateStep): { graph: WorkflowGraph; nodeId: string } {
  const id = slug(c.title, new Set(r8.nodes.map((n) => n.id)));
  const nodes = [...r8.nodes, { id, title: c.title }];
  const edges = [...r8.edges, ...c.depends_on.map((from) => ({ from, to: id }))];
  return { graph: withVersion({ nodes, edges, columns: r8.columns }, r8.history, r8.version, `Added "${c.title}"`), nodeId: id };
}

/** Layered layout: x by dependency depth, y by order within the layer. */
export function layout(nodes: StepNode[], edges: Edge[]): Map<string, { x: number; y: number }> {
  const depth = new Map<string, number>();
  const d = (id: string, stack = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (stack.has(id)) return 0;
    stack.add(id);
    const ps = edges.filter((e) => e.to === id).map((e) => e.from).filter((p) => nodes.some((n) => n.id === p));
    const v = ps.length ? Math.max(...ps.map((p) => d(p, stack))) + 1 : 0;
    depth.set(id, v);
    return v;
  };
  nodes.forEach((n) => d(n.id));
  const perLayer = new Map<number, number>();
  const pos = new Map<string, { x: number; y: number }>();
  for (const n of nodes) {
    const l = depth.get(n.id)!;
    const k = perLayer.get(l) ?? 0;
    perLayer.set(l, k + 1);
    pos.set(n.id, { x: l, y: k });
  }
  return pos;
}
