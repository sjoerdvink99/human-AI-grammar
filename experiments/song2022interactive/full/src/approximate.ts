// Process 6 — Retrieve approximate pattern matches.
// Loop: [tool modify] -> [model_1 match] -> [tool compose], until max steps or the perturbed query is disconnected.
import { composeMatches, perturbQuery } from '../shared/tools';
import type { ApproxMatch, Graph, GraphNode, Match } from '../shared/types';

export interface ApproxStep {
  step: number;
  query: Graph; // perturbed_query_<step>
  removed: GraphNode;
  connected: boolean;
  newCount?: number;
}

export async function runApproximateSearch(opts: {
  query: Graph; // query_graph_1
  matchingIds: string[]; // matching_graphs_1 (excluded from approximate results)
  maxSteps: number;
  match: (q: Graph, exclude: string[]) => Promise<Match[]>; // [model_1 match]
  onStep: (steps: ApproxStep[], acc: ApproxMatch[]) => void;
}): Promise<{ steps: ApproxStep[]; approximateMatches: ApproxMatch[] }> {
  const steps: ApproxStep[] = [];
  let acc: ApproxMatch[] = [];
  let current = opts.query;
  const exclude = new Set(opts.matchingIds);
  for (let step = 1; step <= opts.maxSteps; step++) {
    const p = perturbQuery(current, step); // [tool modify]
    if (!p) break; // pattern too small to perturb further
    const removed = current.nodes.find((n) => n.id === p.removed)!;
    const s: ApproxStep = { step, query: p.graph, removed, connected: p.connected };
    steps.push(s);
    opts.onStep([...steps], acc);
    if (!p.connected) break; // stop when the perturbed query becomes disconnected
    const fresh = await opts.match(p.graph, [...exclude, ...acc.map((m) => m.graphId)]); // [model_1 match]
    const before = acc.length;
    acc = composeMatches(acc, fresh, step, p.graph.id, exclude); // [tool compose]
    s.newCount = acc.length - before;
    opts.onStep([...steps], acc);
    current = p.graph;
  }
  return { steps, approximateMatches: acc };
}
