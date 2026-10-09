// tool_2: graph construction tool. [tool_2 compose]: steps + step_objects -> dependencies
import type { Dependencies, Edge, Step, StepObjects } from '../types';

/**
 * For each step, add an edge from the most recent earlier step that uses each
 * of its objects (shared-object dependency). A step with no such predecessor
 * depends on the step immediately before it (temporal order).
 */
export function composeDependencies(steps: Step[], stepObjects: StepObjects[]): Dependencies {
  const ordered = [...steps].sort((a, b) => a.start - b.start);
  const objsOf = new Map(stepObjects.map((so) => [so.stepId, so.objectIds]));
  const lastUse = new Map<string, string>();
  const edges: Edge[] = [];
  const has = (from: string, to: string) => edges.some((e) => e.from === from && e.to === to);
  ordered.forEach((step, i) => {
    const objs = objsOf.get(step.id) ?? [];
    for (const o of objs) {
      const prev = lastUse.get(o);
      if (prev && !has(prev, step.id)) edges.push({ from: prev, to: step.id, reason: 'shared-object' });
    }
    if (i > 0 && !edges.some((e) => e.to === step.id)) edges.push({ from: ordered[i - 1].id, to: step.id, reason: 'temporal' });
    for (const o of objs) lastUse.set(o, step.id);
  });
  return { nodes: ordered.map((s) => s.id), edges };
}

export function wouldCreateCycle(deps: Dependencies, from: string, to: string): boolean {
  // adding from->to creates a cycle iff `from` is reachable from `to`
  const stack = [to];
  const seen = new Set<string>();
  while (stack.length) {
    const n = stack.pop()!;
    if (n === from) return true;
    if (seen.has(n)) continue;
    seen.add(n);
    deps.edges.filter((e) => e.from === n).forEach((e) => stack.push(e.to));
  }
  return false;
}

/** Longest-path layering for a left-to-right DAG layout. */
export function layers(deps: Dependencies): Record<string, number> {
  const layer: Record<string, number> = {};
  const indeg: Record<string, number> = {};
  deps.nodes.forEach((n) => { indeg[n] = 0; layer[n] = 0; });
  deps.edges.forEach((e) => { if (e.to in indeg) indeg[e.to]++; });
  const queue = deps.nodes.filter((n) => indeg[n] === 0);
  while (queue.length) {
    const n = queue.shift()!;
    for (const e of deps.edges.filter((e) => e.from === n)) {
      layer[e.to] = Math.max(layer[e.to], layer[n] + 1);
      if (--indeg[e.to] === 0) queue.push(e.to);
    }
  }
  return layer;
}

export function sameGraph(a: Dependencies, b: Dependencies) {
  const k = (d: Dependencies) => d.nodes.join(',') + '|' + d.edges.map((e) => `${e.from}>${e.to}`).sort().join(',');
  return k(a) === k(b);
}
