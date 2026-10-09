// tool_1: deterministic graph construction and matching.
import type {
  CandidateEntity,
  CandidateGraph,
  EntitySuggestion,
  KGEdge,
  KGNode,
  KnowledgeGraph,
  RelatedEntity,
  RelationClass,
} from '../types.ts';

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}`;
}

function nodeFromCandidate(c: CandidateEntity): KGNode {
  return { id: c.id, name: c.name, description: c.description, note: '', candidateId: c.id };
}

/** Process 1 — [tool_1 compose]: initial_entities_1* -> knowledge_graph_1 (nodes only; relations come from process 3). */
export function composeGraph(candidates: CandidateEntity[], initialEntityIds: string[]): KnowledgeGraph {
  const chosen = new Set(initialEntityIds);
  return { nodes: candidates.filter((c) => chosen.has(c.id)).map(nodeFromCandidate), edges: [] };
}

const STOP = new Set(
  'a an the of and or to in on for with by is are be as at from that this it its into their which how what why'.split(' '),
);
export function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !STOP.has(w))
      .map((w) => w.replace(/(ies|es|s)$/, '')),
  );
}

/**
 * Process 2 — [tool_1 match]: candidate_entities_1* + knowledge_graph_1 -> entity_suggestions_1*.
 * Uses only those two representations: candidates not yet in the graph, ranked by how strongly their
 * name/definition overlap with nodes already in the graph.
 */
export function matchEntitySuggestions(candidates: CandidateEntity[], kg: KnowledgeGraph, limit = 12): EntitySuggestion[] {
  const inGraph = new Set(kg.nodes.map((n) => n.candidateId ?? n.id));
  const inGraphNames = new Set(kg.nodes.map((n) => n.name.toLowerCase()));
  const nodeToks = kg.nodes.map((n) => ({ n, toks: tokens(`${n.name} ${n.description}`), nameToks: tokens(n.name) }));
  return candidates
    .filter((c) => !inGraph.has(c.id) && !inGraphNames.has(c.name.toLowerCase()))
    .map((c, rank) => {
      const ct = tokens(`${c.name} ${c.description}`);
      let best = 0;
      let bestName = '';
      for (const { n, toks, nameToks } of nodeToks) {
        let shared = 0;
        for (const t of ct) if (toks.has(t)) shared += nameToks.has(t) ? 2 : 1;
        if (shared > best) {
          best = shared;
          bestName = n.name;
        }
      }
      // small prior for extraction order (model_1 orders by importance)
      const score = best + 1 / (rank + 2);
      return {
        candidateId: c.id,
        name: c.name,
        score,
        reason: best > 0 ? `overlaps with “${bestName}”` : 'not yet connected to the graph',
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Process 2 — [tool_1 modify]: selected_entity_1 -> knowledge_graph (node added). */
export function addEntity(kg: KnowledgeGraph, candidate: CandidateEntity): KnowledgeGraph {
  if (kg.nodes.some((n) => n.candidateId === candidate.id || n.id === candidate.id)) return kg;
  return { ...kg, nodes: [...kg.nodes, nodeFromCandidate(candidate)] };
}

/** Split text into sentences for co-occurrence counting. */
function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.toLowerCase());
}

/**
 * Process 3 — [tool_1 match]: source_entity_1 + transcript + candidate_relations + knowledge_graph -> related_entities_1*.
 * Other graph nodes ranked by extracted candidate relations with the source and by sentence co-occurrence in the transcript.
 */
export function matchRelatedEntities(
  sourceId: string,
  kg: KnowledgeGraph,
  candidateRelations: CandidateGraph,
  transcript: string,
): RelatedEntity[] {
  const source = kg.nodes.find((n) => n.id === sourceId);
  if (!source) return [];
  const linked = new Set(
    kg.edges.filter((e) => e.source === sourceId || e.target === sourceId).map((e) => (e.source === sourceId ? e.target : e.source)),
  );
  const sents = sentences(transcript);
  const srcKey = source.candidateId ?? source.id;
  const srcName = source.name.toLowerCase();
  return kg.nodes
    .filter((n) => n.id !== sourceId && !linked.has(n.id))
    .map((n) => {
      const key = n.candidateId ?? n.id;
      const evidence: string[] = [];
      let score = 0;
      for (const r of candidateRelations.edges) {
        if ((r.source === srcKey && r.target === key) || (r.source === key && r.target === srcKey)) {
          score += 3;
          evidence.push(`extracted: ${r.source === srcKey ? source.name : n.name} ${r.label} ${r.source === srcKey ? n.name : source.name}`);
        }
      }
      const name = n.name.toLowerCase();
      const co = sents.filter((s) => s.includes(srcName) && s.includes(name)).length;
      if (co > 0) {
        score += co;
        evidence.push(`co-occur in ${co} sentence${co > 1 ? 's' : ''}`);
      }
      return { nodeId: n.id, name: n.name, score, evidence };
    })
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

/** Process 3 — [tool_1 modify]: entity_pair_1 + relation_class_1 + prompt_preview_1 -> knowledge_graph (edge added). */
export function addRelation(
  kg: KnowledgeGraph,
  pair: { source: string; target: string },
  relationClass: RelationClass,
  prompt: string,
): KnowledgeGraph {
  const edge: KGEdge = { id: newId('e'), source: pair.source, target: pair.target, relationClass, prompt, note: '' };
  return { ...kg, edges: [...kg.edges, edge] };
}

// Process 4 — [human modify] edits applied through these helpers.
export function updateNode(kg: KnowledgeGraph, id: string, patch: Partial<Omit<KGNode, 'id'>>): KnowledgeGraph {
  return { ...kg, nodes: kg.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) };
}
export function updateEdge(kg: KnowledgeGraph, id: string, patch: Partial<Omit<KGEdge, 'id'>>): KnowledgeGraph {
  return { ...kg, edges: kg.edges.map((e) => (e.id === id ? { ...e, ...patch } : e)) };
}
export function deleteNode(kg: KnowledgeGraph, id: string): KnowledgeGraph {
  return { nodes: kg.nodes.filter((n) => n.id !== id), edges: kg.edges.filter((e) => e.source !== id && e.target !== id) };
}
export function deleteEdge(kg: KnowledgeGraph, id: string): KnowledgeGraph {
  return { ...kg, edges: kg.edges.filter((e) => e.id !== id) };
}
export function reverseEdge(kg: KnowledgeGraph, id: string): KnowledgeGraph {
  return { ...kg, edges: kg.edges.map((e) => (e.id === id ? { ...e, source: e.target, target: e.source } : e)) };
}
