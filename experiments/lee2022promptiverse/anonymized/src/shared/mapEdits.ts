// Process 4: [human modify] r14 -> r5. Pure helpers applied by the Inspector's direct edits.
import type { ConceptGraph, Relation } from "./types";

export function renameNode(g: ConceptGraph, id: string, label: string): ConceptGraph {
  const l = label.trim();
  if (!l) return g;
  return { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, label: l } : n)) };
}

export function deleteNode(g: ConceptGraph, id: string): ConceptGraph {
  return {
    nodes: g.nodes.filter((n) => n.id !== id),
    edges: g.edges.filter((e) => e.source !== id && e.target !== id),
  };
}

export function deleteEdge(g: ConceptGraph, id: string): ConceptGraph {
  return { ...g, edges: g.edges.filter((e) => e.id !== id) };
}

export function updateEdge(
  g: ConceptGraph,
  id: string,
  patch: { relation?: Relation; proposition?: string },
): ConceptGraph {
  return { ...g, edges: g.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)) };
}

export function reverseEdge(g: ConceptGraph, id: string): ConceptGraph {
  return {
    ...g,
    edges: g.edges.map((e) =>
      e.id === id ? { ...e, source: e.target, target: e.source, proposition: undefined } : e,
    ),
  };
}
