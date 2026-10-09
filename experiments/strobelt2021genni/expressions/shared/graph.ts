// Deterministic tool steps over graphs: compose, extract (beam tree), validation, ranges.
import { BeamNode, Candidate, ConstraintGraph, END, FieldRanges, OTHER, Row, Segment, START } from './types.ts';

export function emptyGraph(): ConstraintGraph {
  return { nodes: [START, END], edges: [] };
}

/** Collapse consecutive identical states: [a,a,b] -> [a,b]. */
export function stateSequence(segments: Segment[]): string[] {
  const out: string[] = [];
  for (const s of segments) if (out[out.length - 1] !== s.state) out.push(s.state);
  return out;
}

/** [tool compose] — add the path START → states… → END to the graph (union). */
export function composeGraph(graph: ConstraintGraph, states: string[]): ConstraintGraph {
  const nodes = [...graph.nodes];
  const edges = graph.edges.map((e) => [...e] as [string, string]);
  const path = [START, ...states, END];
  for (const s of path) if (!nodes.includes(s)) nodes.splice(nodes.length - 1, 0, s);
  for (let i = 0; i < path.length - 1; i++) {
    if (!edges.some(([a, b]) => a === path[i] && b === path[i + 1])) edges.push([path[i], path[i + 1]]);
  }
  // keep END last for readability
  const withoutEnd = nodes.filter((n) => n !== END);
  return { nodes: [...withoutEnd, END], edges };
}

export function hasEdges(graph: ConstraintGraph | null | undefined): graph is ConstraintGraph {
  return !!graph && graph.edges.length > 0;
}

/** Check that a state sequence is a START→END path; also checks vocabulary. */
export function validateSequence(states: string[], vocabulary: string[], graph?: ConstraintGraph | null, prefix?: string[]): string[] {
  const problems: string[] = [];
  for (const s of states) if (!vocabulary.includes(s)) problems.push(`unknown state "${s}"`);
  if (prefix && prefix.length) {
    const head = states.slice(0, prefix.length);
    if (head.join('>') !== prefix.join('>')) problems.push(`does not start with prefix ${prefix.join(' → ')}`);
  }
  if (hasEdges(graph)) {
    const path = [START, ...states, END];
    for (let i = 0; i < path.length - 1; i++) {
      if (!graph.edges.some(([a, b]) => a === path[i] && b === path[i + 1])) problems.push(`transition ${path[i]} → ${path[i + 1]} not allowed`);
    }
  }
  return problems;
}

export function toCandidate(segments: Segment[], vocabulary: string[], graph?: ConstraintGraph | null, prefix?: string[]): Candidate {
  const problems = validateSequence(stateSequence(segments), vocabulary, graph, prefix);
  return { segments, valid: problems.length === 0, problems };
}

/** State vocabulary: one state per dataset column plus "other". */
export function vocabularyFor(columns: string[]): string[] {
  return [...columns, OTHER];
}

/** [tool extract] — build a prefix tree over the state sequences of k candidates. */
export function buildBeamTree(candidates: Candidate[]): BeamNode {
  const root: BeamNode = { id: 'root', state: START, path: [], candidates: candidates.map((_, i) => i), children: [] };
  candidates.forEach((c, ci) => {
    let node = root;
    for (const s of [...stateSequence(c.segments), END]) {
      let child = node.children.find((ch) => ch.state === s);
      if (!child) {
        const path = s === END ? node.path : [...node.path, s];
        child = { id: `${node.id}/${s}`, state: s, path, candidates: [], children: [] };
        node.children.push(child);
      }
      child.candidates.push(ci);
      node = child;
    }
  });
  return root;
}

/** All edges reachable from START and co-reachable to END are kept; others are pruned for export. */
export function prune(graph: ConstraintGraph): ConstraintGraph {
  const fwd = new Set<string>([START]);
  const bwd = new Set<string>([END]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [a, b] of graph.edges) {
      if (fwd.has(a) && !fwd.has(b)) { fwd.add(b); changed = true; }
      if (bwd.has(b) && !bwd.has(a)) { bwd.add(a); changed = true; }
    }
  }
  const keep = (n: string) => fwd.has(n) && bwd.has(n);
  return { nodes: graph.nodes.filter(keep), edges: graph.edges.filter(([a, b]) => keep(a) && keep(b)) };
}

/** [tool select] — sample n rows deterministically from a seed. */
export function sampleRows(rows: Row[], n: number, seed = 1): Row[] {
  let s = seed >>> 0 || 1;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const idx = rows.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return idx.slice(0, Math.min(n, rows.length)).map((i) => rows[i]);
}

/** [tool execute] — cartesian product of field ranges, capped. */
export function expandRanges(ranges: FieldRanges, columns: string[], cap = 12): { rows: Row[]; total: number } {
  const fields = columns.filter((c) => (ranges[c] ?? []).length > 0);
  let rows: Row[] = [{}];
  for (const f of fields) {
    const next: Row[] = [];
    for (const r of rows) for (const v of ranges[f]) next.push({ ...r, [f]: v });
    rows = next;
  }
  const total = fields.length ? rows.length : 0;
  return { rows: fields.length ? rows.slice(0, cap) : [], total };
}
