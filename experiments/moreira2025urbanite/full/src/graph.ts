// Pure dataflow graph helpers shared by the client and tool_1.
import type { Dataflow } from './types';

export function nextNodeId(flow: Dataflow): string {
  const max = flow.nodes.reduce((m, n) => Math.max(m, Number(n.id.replace(/\D/g, '')) || 0), 0);
  return `n${max + 1}`;
}

export function addEdge(flow: Dataflow, source: string, target: string): void {
  if (source === target || flow.edges.some((e) => e.source === source && e.target === target)) return;
  if (createsCycle(flow, source, target)) return;
  flow.edges.push({ id: `e_${source}_${target}`, source, target });
}

export function createsCycle(flow: Dataflow, source: string, target: string): boolean {
  // adding source→target creates a cycle iff source is reachable from target
  const stack = [target];
  const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === source) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    flow.edges.filter((e) => e.source === cur).forEach((e) => stack.push(e.target));
  }
  return false;
}

/** Column-per-depth layout. */
export function layoutDataflow(flow: Dataflow): Dataflow {
  const depth = new Map<string, number>();
  const order = topologicalOrder(flow);
  for (const id of order) {
    const ups = flow.edges.filter((e) => e.target === id).map((e) => depth.get(e.source) ?? 0);
    depth.set(id, ups.length ? Math.max(...ups) + 1 : 0);
  }
  const rows = new Map<number, number>();
  for (const id of order) {
    const d = depth.get(id)!;
    const r = rows.get(d) ?? 0;
    rows.set(d, r + 1);
    const node = flow.nodes.find((n) => n.id === id)!;
    node.position = { x: 40 + d * 300, y: 40 + r * 190 };
  }
  return flow;
}

export function topologicalOrder(flow: Dataflow): string[] {
  const indeg = new Map(flow.nodes.map((n) => [n.id, 0]));
  flow.edges.forEach((e) => indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1));
  const queue = flow.nodes.filter((n) => indeg.get(n.id) === 0).map((n) => n.id);
  const out: string[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    out.push(id);
    for (const e of flow.edges.filter((e) => e.source === id)) {
      indeg.set(e.target, indeg.get(e.target)! - 1);
      if (indeg.get(e.target) === 0) queue.push(e.target);
    }
  }
  // any nodes left are in cycles; append them so they are still laid out
  flow.nodes.forEach((n) => !out.includes(n.id) && out.push(n.id));
  return out;
}

/** Ids of all ancestors of a node, in execution order, followed by the node itself. */
export function executionPlan(flow: Dataflow, nodeId: string): string[] {
  const needed = new Set<string>();
  const visit = (id: string) => {
    if (needed.has(id)) return;
    needed.add(id);
    flow.edges.filter((e) => e.target === id).forEach((e) => visit(e.source));
  };
  visit(nodeId);
  return topologicalOrder(flow).filter((id) => needed.has(id));
}

