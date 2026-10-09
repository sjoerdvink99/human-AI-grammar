// tool_2: deterministic prompt generation from the knowledge graph.
import type {
  KnowledgeGraph,
  PromptDyad,
  RelationClass,
  ScaffoldingPrompt,
  SinglePrompt,
  TraversalPath,
} from '../types.ts';

const TEMPLATES: Record<RelationClass, string> = {
  'is-a': 'What makes {S} a kind of {T}?',
  'part-of': 'What role does {S} play as part of {T}?',
  causes: 'How does {S} lead to {T}?',
  enables: 'How does {S} make {T} possible?',
  requires: 'Why does {S} depend on {T}?',
  'example-of': 'In what way is {S} an example of {T}?',
  'contrasts-with': 'How does {S} differ from {T}?',
  'used-for': 'How is {S} used for {T}?',
  'property-of': 'Why is {S} a characteristic of {T}?',
  'related-to': 'How is {S} related to {T}?',
};

/** Process 3 — [tool_2 generate]: entity_pair_1 + relation_class_1 -> prompt_preview_1. */
export function generatePrompt(sourceName: string, targetName: string, relationClass: RelationClass): string {
  return TEMPLATES[relationClass].replace('{S}', sourceName).replace('{T}', targetName);
}

/**
 * Process 5 — [tool_2 select]: knowledge_graph_1 -> traversal_paths_1*.
 * Maximal simple directed paths (depth-first) starting from nodes without incoming edges; nodes in
 * cycles with no root are used as starts too. Paths that are a prefix of a longer path are dropped.
 */
export function selectTraversalPaths(kg: KnowledgeGraph, maxEdges = 5, maxPaths = 60): TraversalPath[] {
  const out = new Map<string, { id: string; source: string; target: string }[]>();
  for (const e of kg.edges) out.set(e.source, [...(out.get(e.source) ?? []), e]);
  const hasIncoming = new Set(kg.edges.map((e) => e.target));
  const withEdges = kg.nodes.filter((n) => out.has(n.id));
  let starts = withEdges.filter((n) => !hasIncoming.has(n.id));
  // nodes only reachable through cycles
  const reach = new Set<string>();
  const visit = (id: string) => {
    if (reach.has(id)) return;
    reach.add(id);
    for (const e of out.get(id) ?? []) visit(e.target);
  };
  starts.forEach((n) => visit(n.id));
  starts = [...starts, ...withEdges.filter((n) => !reach.has(n.id))];

  const paths: TraversalPath[] = [];
  const dfs = (nodeIds: string[], edgeIds: string[]) => {
    if (paths.length >= maxPaths) return;
    const last = nodeIds[nodeIds.length - 1];
    const next = (out.get(last) ?? []).filter((e) => !nodeIds.includes(e.target));
    if (next.length === 0 || edgeIds.length >= maxEdges) {
      if (edgeIds.length > 0) paths.push({ id: `p${paths.length + 1}`, nodeIds, edgeIds });
      return;
    }
    for (const e of next) dfs([...nodeIds, e.target], [...edgeIds, e.id]);
  };
  for (const s of starts) dfs([s.id], []);
  return paths;
}

/** Process 5 — [tool_2 generate]: traversal_paths_1* -> single_prompts_1* (one per edge on any path). */
export function generateSinglePrompts(kg: KnowledgeGraph, paths: TraversalPath[]): SinglePrompt[] {
  const name = (id: string) => kg.nodes.find((n) => n.id === id)?.name ?? id;
  const seen = new Set<string>();
  const prompts: SinglePrompt[] = [];
  for (const p of paths)
    for (const eid of p.edgeIds) {
      if (seen.has(eid)) continue;
      seen.add(eid);
      const e = kg.edges.find((x) => x.id === eid);
      if (!e) continue;
      // The prompt committed with the edge (possibly edited by the user) takes precedence over the template.
      const text = e.prompt.trim() || generatePrompt(name(e.source), name(e.target), e.relationClass);
      prompts.push({ id: `sp-${eid}`, edgeId: eid, text });
    }
  return prompts;
}

/** Process 5 — [tool_2 compose]: single_prompts_1* -> prompt_dyads_1* (consecutive edges along each path). */
export function composeDyads(paths: TraversalPath[], singles: SinglePrompt[]): PromptDyad[] {
  const byEdge = new Map(singles.map((s) => [s.edgeId, s]));
  const dyads: PromptDyad[] = [];
  const seen = new Set<string>();
  for (const p of paths)
    for (let i = 0; i + 1 < p.edgeIds.length; i++) {
      const a = byEdge.get(p.edgeIds[i]);
      const b = byEdge.get(p.edgeIds[i + 1]);
      if (!a || !b) continue;
      const key = `${a.edgeId}|${b.edgeId}`;
      const id = `dy-${p.id}-${i}`;
      if (seen.has(key)) {
        // keep one dyad per edge pair but still let other paths reference it
        dyads.push({ ...dyads.find((d) => `${d.first.edgeId}|${d.second.edgeId}` === key)!, id, pathId: p.id });
        continue;
      }
      seen.add(key);
      dyads.push({ id, pathId: p.id, first: a, second: b, text: `${a.text} Building on that: ${b.text}` });
    }
  return dyads;
}

/** Process 5 — [tool_2 compose]: prompt_dyads_1* -> scaffolding_prompts_1* (dyads chained along a full path). */
export function composeScaffolding(kg: KnowledgeGraph, paths: TraversalPath[], dyads: PromptDyad[]): ScaffoldingPrompt[] {
  const name = (id: string) => kg.nodes.find((n) => n.id === id)?.name ?? id;
  return paths
    .map((p) => {
      const ds = dyads.filter((d) => d.pathId === p.id);
      if (ds.length === 0) return null;
      const steps = [ds[0].first.text, ...ds.map((d) => d.second.text)];
      const first = name(p.nodeIds[0]);
      const last = name(p.nodeIds[p.nodeIds.length - 1]);
      steps.push(`Putting it together: how does ${first} ultimately connect to ${last}?`);
      return {
        id: `sc-${p.id}`,
        pathId: p.id,
        title: p.nodeIds.map(name).join(' → '),
        steps,
        text: steps.map((s, i) => `${i + 1}. ${s}`).join('\n'),
      };
    })
    .filter((x): x is ScaffoldingPrompt => x !== null);
}
