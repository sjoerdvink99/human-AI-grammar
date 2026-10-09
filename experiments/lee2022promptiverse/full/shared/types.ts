import type { LearningPattern, RelationClass } from './relations';

/** candidate_entities_1 item: concept extracted by model_1, with sentence indices into transcript_1 */
export interface CandidateEntity {
  id: string;
  label: string;
  sentences: number[];
}

/** candidate_relations_1: graph of model_1-extracted links between candidate entities */
export interface CandidateRelations {
  links: { source: string; target: string }[]; // candidate entity ids
}

export interface KGNode {
  id: string;
  label: string;
  sentences: number[];
}

export interface KGEdge {
  id: string;
  source: string; // head node id
  target: string; // tail node id
  relation: RelationClass;
}

/** knowledge_graph_1 */
export interface KnowledgeGraph {
  nodes: KGNode[];
  edges: KGEdge[];
}

/** related_entities_1 item */
export interface RelatedEntity {
  nodeId: string;
  score: number;
  reason: string;
}

/** recommended_classes_1 item */
export interface RecommendedClass {
  relation: RelationClass;
  score: number;
}

/** annotation_1 */
export type Annotation = { kind: 'node'; id: string } | { kind: 'edge'; id: string };

export interface Triplet {
  head: string; // label
  relation: RelationClass;
  tail: string; // label
  edgeId?: string;
}

export type Elicit = 'head' | 'tail' | 'relation';

/** single_prompts_1 item / prompt_preview_1 */
export interface SinglePrompt {
  id: string;
  triplet: Triplet;
  elicit: Elicit;
  question: string;
  answer: string;
}

/** traversal_paths_1 item */
export interface TraversalPath {
  id: string;
  pattern: LearningPattern;
  triplets: [Triplet, Triplet];
  /** label of the entity shared by the two triplets */
  pivot: string;
}

/** prompt_dyads_1 item */
export interface PromptDyad {
  id: string;
  pathId: string;
  pattern: LearningPattern;
  first: SinglePrompt;
  second: SinglePrompt;
}

export interface ScaffoldTurn {
  role: 'opener' | 'step' | 'synthesis';
  question: string;
  expected: string;
  provided: string[];
  elicited: string[];
}

/** scaffolding_prompts_1 item */
export interface ScaffoldingPrompt {
  id: string;
  pattern: LearningPattern;
  pathId: string;
  variant: string;
  turns: ScaffoldTurn[];
}

export interface Project {
  transcript: string;
  candidateEntities: CandidateEntity[] | null;
  candidateRelations: CandidateRelations | null;
  knowledgeGraph: KnowledgeGraph | null;
}
