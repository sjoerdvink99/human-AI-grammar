// tool_1 — the knowledge graph annotation interface's deterministic operations.
import type { RelationClass } from './relations';
import type {
  CandidateEntity,
  CandidateRelations,
  KGEdge,
  KGNode,
  KnowledgeGraph,
  RelatedEntity,
} from './types';
import { sentencesContaining, slug, splitSentences } from './text';

function uniqueNodeId(graph: KnowledgeGraph, label: string): string {
  const base = slug(label) || 'entity';
  let id = base;
  let i = 2;
  while (graph.nodes.some((n) => n.id === id)) id = `${base}_${i++}`;
  return id;
}

export function findNodeByLabel(graph: KnowledgeGraph, label: string): KGNode | undefined {
  const s = slug(label);
  return graph.nodes.find((n) => slug(n.label) === s);
}

/** Process 1 — [tool_1 compose]: initial_entities_1 → knowledge_graph_1 (nodes only). */
export function composeInitialGraph(transcript: string, initialEntities: string[]): KnowledgeGraph {
  const sentences = splitSentences(transcript);
  const graph: KnowledgeGraph = { nodes: [], edges: [] };
  for (const label of initialEntities) {
    const clean = label.trim();
    if (!clean || findNodeByLabel(graph, clean)) continue;
    graph.nodes.push({ id: uniqueNodeId(graph, clean), label: clean, sentences: sentencesContaining(clean, sentences) });
  }
  return graph;
}

/**
 * Process 2 — [tool_1 match]: candidate entities not yet in the graph that appear in the
 * same sentence as an annotated entity. Score = number of shared sentences.
 */
export function matchEntitySuggestions(
  candidates: CandidateEntity[],
  graph: KnowledgeGraph,
): (CandidateEntity & { score: number; coEntities: string[] })[] {
  const annotated = new Map<number, string[]>();
  for (const n of graph.nodes) for (const s of n.sentences) annotated.set(s, [...(annotated.get(s) ?? []), n.label]);
  const out: (CandidateEntity & { score: number; coEntities: string[] })[] = [];
  for (const c of candidates) {
    if (findNodeByLabel(graph, c.label)) continue;
    const shared = c.sentences.filter((s) => annotated.has(s));
    if (shared.length === 0) continue;
    const co = [...new Set(shared.flatMap((s) => annotated.get(s) ?? []))];
    out.push({ ...c, score: shared.length, coEntities: co });
  }
  return out.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label));
}

/** Process 2 — [tool_1 modify]: add selected_entity_1 to the graph. */
export function addEntity(graph: KnowledgeGraph, entity: { label: string; sentences: number[] }): KnowledgeGraph {
  if (findNodeByLabel(graph, entity.label)) return graph;
  const node: KGNode = { id: uniqueNodeId(graph, entity.label), label: entity.label.trim(), sentences: [...entity.sentences] };
  return { ...graph, nodes: [...graph.nodes, node] };
}

export function connected(graph: KnowledgeGraph, a: string, b: string): boolean {
  return graph.edges.some((e) => (e.source === a && e.target === b) || (e.source === b && e.target === a));
}

/**
 * Process 3 — [tool_1 match]: nodes possibly related to source_entity_1, using model_1's
 * candidate_relations_1 and sentence co-occurrence in transcript_1.
 */
export function matchRelatedEntities(
  graph: KnowledgeGraph,
  candidateEntities: CandidateEntity[],
  candidateRelations: CandidateRelations,
  sourceId: string,
): RelatedEntity[] {
  const source = graph.nodes.find((n) => n.id === sourceId);
  if (!source) return [];
  const candBySlug = new Map(candidateEntities.map((c) => [slug(c.label), c.id]));
  const srcCand = candBySlug.get(slug(source.label));
  const out: RelatedEntity[] = [];
  for (const n of graph.nodes) {
    if (n.id === sourceId || connected(graph, sourceId, n.id)) continue;
    const reasons: string[] = [];
    let score = 0;
    const nCand = candBySlug.get(slug(n.label));
    if (
      srcCand &&
      nCand &&
      candidateRelations.links.some(
        (l) => (l.source === srcCand && l.target === nCand) || (l.source === nCand && l.target === srcCand),
      )
    ) {
      score += 3;
      reasons.push('extracted relation');
    }
    const shared = n.sentences.filter((s) => source.sentences.includes(s)).length;
    if (shared > 0) {
      score += shared;
      reasons.push(`${shared} shared sentence${shared > 1 ? 's' : ''}`);
    }
    if (score > 0) out.push({ nodeId: n.id, score, reason: reasons.join(', ') });
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Process 3 — [tool_1 modify]: commit the confirmed relation. */
export function addRelation(
  graph: KnowledgeGraph,
  pair: { source: string; target: string },
  relation: RelationClass,
): KnowledgeGraph {
  let i = graph.edges.length + 1;
  let id = `e${i}`;
  while (graph.edges.some((e) => e.id === id)) id = `e${++i}`;
  const edge: KGEdge = { id, source: pair.source, target: pair.target, relation };
  return { ...graph, edges: [...graph.edges, edge] };
}

// Process 4 — [human modify] edit operations on annotation_1.

/** Rename keeps the node's sentence anchors: it is the same concept, relabelled. */
export function renameNode(graph: KnowledgeGraph, id: string, label: string): KnowledgeGraph {
  const clean = label.trim();
  if (!clean) return graph;
  return { ...graph, nodes: graph.nodes.map((n) => (n.id === id ? { ...n, label: clean } : n)) };
}

export function removeNode(graph: KnowledgeGraph, id: string): KnowledgeGraph {
  return {
    nodes: graph.nodes.filter((n) => n.id !== id),
    edges: graph.edges.filter((e) => e.source !== id && e.target !== id),
  };
}

export function setEdgeRelation(graph: KnowledgeGraph, id: string, relation: RelationClass): KnowledgeGraph {
  return { ...graph, edges: graph.edges.map((e) => (e.id === id ? { ...e, relation } : e)) };
}

export function reverseEdge(graph: KnowledgeGraph, id: string): KnowledgeGraph {
  return { ...graph, edges: graph.edges.map((e) => (e.id === id ? { ...e, source: e.target, target: e.source } : e)) };
}

export function removeEdge(graph: KnowledgeGraph, id: string): KnowledgeGraph {
  return { ...graph, edges: graph.edges.filter((e) => e.id !== id) };
}
