// Representations of the design, named after their identifiers (without version).

/** transcript: artifact language */
export type Transcript = string;

/** one item of candidate_entities: artifact language* */
export interface CandidateEntity {
  id: string;
  name: string;
  description: string;
  quote: string;
}

/** an edge of candidate_relations: artifact graph */
export interface CandidateRelation {
  source: string; // candidate entity id
  target: string; // candidate entity id
  label: string; // free-text relation phrase from the transcript
  evidence: string;
}

/** candidate_relations: artifact graph (nodes = candidate entities) */
export interface CandidateGraph {
  edges: CandidateRelation[];
}

/** relation_class / recommended_classes: label categorical — the fixed set */
export const RELATION_CLASSES = [
  'is-a',
  'part-of',
  'causes',
  'enables',
  'requires',
  'example-of',
  'contrasts-with',
  'used-for',
  'property-of',
  'related-to',
] as const;
export type RelationClass = (typeof RELATION_CLASSES)[number];

export function isRelationClass(x: unknown): x is RelationClass {
  return typeof x === 'string' && (RELATION_CLASSES as readonly string[]).includes(x);
}

export interface KGNode {
  id: string;
  name: string;
  description: string;
  note: string;
  candidateId?: string;
}

export interface KGEdge {
  id: string;
  source: string; // KGNode id
  target: string; // KGNode id
  relationClass: RelationClass;
  prompt: string; // prompt_preview committed with the edge
  note: string;
}

/** knowledge_graph: artifact graph */
export interface KnowledgeGraph {
  nodes: KGNode[];
  edges: KGEdge[];
}

/** entity_suggestions: selection language* */
export interface EntitySuggestion {
  candidateId: string;
  name: string;
  score: number;
  reason: string;
}

/** related_entities: selection graph* */
export interface RelatedEntity {
  nodeId: string;
  name: string;
  score: number;
  evidence: string[];
}

/** entity_pair: selection graph */
export interface EntityPair {
  source: string;
  target: string;
}

/** recommended_classes: label categorical* */
export interface RecommendedClass {
  relationClass: RelationClass;
  confidence: number; // 0..1
  rationale: string;
}

/** annotation: selection graph */
export type Annotation = { kind: 'node'; id: string } | { kind: 'edge'; id: string };

/** traversal_paths: selection graph* */
export interface TraversalPath {
  id: string;
  nodeIds: string[];
  edgeIds: string[];
}

/** single_prompts: artifact language* */
export interface SinglePrompt {
  id: string;
  edgeId: string;
  text: string;
}

/** prompt_dyads: artifact language* */
export interface PromptDyad {
  id: string;
  pathId: string;
  first: SinglePrompt;
  second: SinglePrompt;
  text: string;
}

/** scaffolding_prompts: artifact language* */
export interface ScaffoldingPrompt {
  id: string;
  pathId: string;
  title: string;
  steps: string[];
  text: string;
}
