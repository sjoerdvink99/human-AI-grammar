// Types shared by server and web. Names follow the design's representation identifiers.

/** documents: the text documents of the corpus */
export interface Doc {
  id: string;
  title: string;
  text: string;
}

/** corpus_keywords: descriptive keywords extracted from the documents */
export interface Keyword {
  word: string;
  score: number; // summed TF-IDF
  df: number; // document frequency
}

/** seed_concepts: initial seed words for each concept (model_1 output) */
export interface SeedConcept {
  name: string;
  seeds: string[];
}

/** concept_vectors: concepts expanded with related words (vectors stay on the server) */
export interface ConceptVector {
  name: string;
  seeds: string[];
  words: { word: string; sim: number }[];
}

/** word_positions: 2-D positions of words, concept-anchored */
export type WordPositions = Record<string, { x: number; y: number }>;

/** concept_hierarchy node: a cluster of related words */
export interface ConceptNode {
  id: string;
  name: string;
  parentId: string | null;
  words: string[]; // words directly in this node
  color: string;
}

/** weighted_keywords */
export interface WeightedKeyword {
  word: string;
  weight: number; // 0..1
  conceptId: string | null;
}

/** topic_hierarchy node */
export interface Topic {
  id: string;
  label: string;
  parentId: string | null;
  keywords: string[];
  docIds: string[]; // documents assigned directly (leaf topics)
}

/** edit_action */
export type EditAction = 'promote' | 'demote' | 'reassign' | 'split' | 'merge' | 'remove';

export interface EditRequest {
  action: EditAction;
  words: string[]; // selected_words
  targetId?: string | null; // reassign / demote target concept
  name?: string; // name for split result
  conceptIds?: string[]; // merge: explicit concepts to merge (used by recommendations)
}

/** quality_scores */
export interface QualityScore {
  kind: 'concept' | 'word' | 'topic';
  id: string;
  label: string;
  metric: string;
  value: number;
}

/** recommendations / recommendation */
export interface Recommendation {
  id: string;
  edit: EditRequest;
  title: string;
  reason: string;
  severity: number;
}

/** target_region */
export interface Region {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface ModelInfo {
  step: string;
  source: 'model' | 'cache' | 'fallback';
  error?: string;
  at: string;
}

/** Everything the client renders. */
export interface WorkspaceView {
  corpusName: string;
  documentCount: number;
  conceptHierarchy: ConceptNode[];
  wordPositions: WordPositions;
  projectionVersion: number;
  descriptorScores: Record<string, number>;
  keywords: string[]; // canvas vocabulary (concept words + top unassigned keywords)
  weightedKeywords: WeightedKeyword[];
  topicHierarchy: Topic[];
  topicVersion: number;
  conceptsEditedSinceProjection: boolean;
  conceptsEditedSinceTopics: boolean;
  modelLog: ModelInfo[];
}

export interface TopicDocument {
  id: string;
  title: string;
  snippet: string;
}

export interface DocumentDetail {
  id: string;
  title: string;
  text: string;
  keywords: { word: string; score: number; conceptId: string | null }[];
}

export interface GuideStep {
  recommendation: Recommendation | null;
  targetRegion: Region | null;
  remaining: number;
  qualitySummary: QualityScore[];
}
