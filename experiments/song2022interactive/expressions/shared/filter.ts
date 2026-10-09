import type { AttributeConstraints, Correspondence, Graph, Match } from './types';

export const EMPTY_CONSTRAINTS: AttributeConstraints = {
  scenes: [], minNodes: null, maxNodes: null, requiredLabels: [], minMatchedArea: null, minConfidence: null,
};

/** [tool select]: (attribute_constraints_1) + (matching_graphs_1)* -> (filtered_matches_1)* */
export function selectMatches(
  constraints: AttributeConstraints,
  matches: Match[],
  db: Map<string, Graph>,
  correspondences: Correspondence[],
): Match[] {
  return matches.filter((m) => {
    const g = db.get(m.graphId);
    if (!g) return false;
    if (constraints.scenes.length && !constraints.scenes.includes(g.scene)) return false;
    if (constraints.minNodes != null && g.nodes.length < constraints.minNodes) return false;
    if (constraints.maxNodes != null && g.nodes.length > constraints.maxNodes) return false;
    const labels = new Set(g.nodes.map((n) => n.label));
    if (!constraints.requiredLabels.every((l) => labels.has(l))) return false;
    if (constraints.minConfidence != null && m.confidence < constraints.minConfidence) return false;
    if (constraints.minMatchedArea != null) {
      const area = correspondences
        .filter((c) => c.graphId === g.id)
        .reduce((s, c) => s + (g.nodes.find((n) => n.id === c.targetNode)?.area ?? 0), 0);
      if (area < constraints.minMatchedArea) return false;
    }
    return true;
  });
}
