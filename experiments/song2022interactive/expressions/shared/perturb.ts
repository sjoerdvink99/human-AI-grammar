import type { ApproximateMode, Match, QueryGraph } from './types';

/** Small deterministic PRNG so perturbations are reproducible for a given round. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

function isConnectedWithout(q: QueryGraph, nodeId: number): boolean {
  const nodes = q.nodes.filter((n) => n.id !== nodeId).map((n) => n.id);
  if (nodes.length <= 1) return true;
  const adj = new Map<number, number[]>(nodes.map((n) => [n, []]));
  for (const [a, b] of q.edges) if (a !== nodeId && b !== nodeId) { adj.get(a)!.push(b); adj.get(b)!.push(a); }
  const seen = new Set([nodes[0]]);
  const stack = [nodes[0]];
  while (stack.length) for (const nb of adj.get(stack.pop()!)!) if (!seen.has(nb)) { seen.add(nb); stack.push(nb); }
  return seen.size === nodes.length;
}

/**
 * [tool modify]: query + (approximate_mode_1: categorical) -> (perturbed_query_n: instruction graph)
 * Applies one relaxation of the chosen kind. Returns null when the query can't be relaxed further.
 */
export function perturbQuery(q: QueryGraph, mode: ApproximateMode, round: number): QueryGraph | null {
  const rand = rng(round * 7919 + q.nodes.length * 31 + q.edges.length);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const base = { ...q, nodes: q.nodes.map((n) => ({ ...n })), edges: q.edges.map(([a, b]) => [a, b] as [number, number]), perturbations: [...(q.perturbations ?? [])] };
  if (mode === 'drop_edge') {
    if (base.edges.length === 0) return null;
    const e = pick(base.edges);
    base.edges = base.edges.filter((x) => x !== e);
    const la = q.nodes.find((n) => n.id === e[0])?.label, lb = q.nodes.find((n) => n.id === e[1])?.label;
    base.perturbations.push(`dropped edge ${la}#${e[0]}–${lb}#${e[1]}`);
    return base;
  }
  if (mode === 'drop_node') {
    if (base.nodes.length <= 2) return null;
    const candidates = base.nodes.filter((n) => isConnectedWithout(q, n.id));
    const n = pick(candidates.length ? candidates : base.nodes);
    base.nodes = base.nodes.filter((x) => x.id !== n.id);
    base.edges = base.edges.filter(([a, b]) => a !== n.id && b !== n.id);
    base.perturbations.push(`dropped node ${n.label}#${n.id}`);
    return base;
  }
  const labelled = base.nodes.filter((n) => n.label !== '*');
  if (labelled.length <= 1) return null; // keep at least one concrete label
  const n = pick(labelled);
  base.perturbations.push(`relaxed label of ${n.label}#${n.id} to any`);
  n.label = '*';
  return base;
}

/** [tool compose]: existing matches + newly found matches -> (approximate_matches_1)* (union, earliest round wins). */
export function composeMatches(existing: Match[], found: Match[], round: number): Match[] {
  const seen = new Set(existing.map((m) => m.graphId));
  return [...existing, ...found.filter((m) => !seen.has(m.graphId)).map((m) => ({ ...m, round }))];
}
