import type { Edge, Idea, IdeaMap } from './types.ts';

/**
 * Process 7, [tool_1 extract]: focused_idea + idea_map -> focused_path.
 * Follows incoming derivation edges back to a root and returns the chain root -> focused idea,
 * together with the edges along it.
 */
export function extractPath(map: IdeaMap, focusedId: string): { ideas: Idea[]; edges: Edge[] } {
  const byId = new Map(map.ideas.map((i) => [i.id, i]));
  const ideas: Idea[] = [];
  const edges: Edge[] = [];
  const seen = new Set<string>();
  let cur = byId.get(focusedId);
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    ideas.unshift(cur);
    const incoming = map.edges.find((e) => e.target === cur!.id);
    if (!incoming) break;
    edges.unshift(incoming);
    cur = byId.get(incoming.source);
  }
  return { ideas, edges };
}

/** Process 6, [tool_1 translate] helper: ideas in creation order. */
export function inCreationOrder(map: IdeaMap): Idea[] {
  return [...map.ideas].sort((a, b) => a.order - b.order);
}
