// Types named after the design's representations (identifier without version).

export interface CorpusKeyword { word: string; score: number; df: number }           // corpus_keywords
export interface SeedConcept { name: string; description: string; seed_words: string[] } // seed_concepts
export interface ConceptWord { word: string; sim: number; seed?: boolean; score?: number }
export interface ConceptVector { id: string; name: string; description: string; words: ConceptWord[] } // concept_vectors

export interface ConceptNode {                                                          // concept_hierarchy
  id: string;
  name: string;
  description: string;
  words: { word: string; sim: number; score: number }[];
  children: ConceptNode[];
}

export interface WordPosition { word: string; x: number; y: number }                   // word_positions

export interface TopicNode {                                                            // topic_hierarchy
  id: string;
  concept_id: string | null;
  name: string;
  guided: boolean;
  top_words: { word: string; weight: number }[];
  own_doc_count: number;
  doc_count: number;
  share: number;
  children: TopicNode[];
}

export interface Workspace {
  concept_hierarchy: ConceptNode;
  concept_history_depth: number;
  word_positions: WordPosition[];
  word_positions_version: number;
  projection_method: ProjectionUpdate;
  context_words: string[];
  descriptor_scores: Record<string, number>;                                            // descriptor_scores
  weighted_keywords_version: number;
  topic_hierarchy: TopicNode;
  topic_version: number;
  previous_topic_counts: Record<string, number> | null;
  guidance: number;
  concepts_changed_since_training: boolean;
}

export interface TopicDocument { id: number; weight: number; snippet: string; label: string | null } // topic_documents
export interface DocumentDetail {
  document: { id: number; text: string; label: string | null };                         // selected_document
  document_keywords: { word: string; score: number }[];                                 // document_keywords
  topic_words: string[];
  concept_words: Record<string, string>;
}

export type EditAction = "assign" | "remove" | "new_concept" | "new_subconcept";        // edit_action
export type ProjectionUpdate = "tsne" | "pca" | "mds" | "concept_lda";                  // projection_update
export type TopicUpdate = "sync" | "strengthen" | "loosen";                             // topic_update
export type AcceptedAction = "accept" | "reject";                                       // accepted_action

export interface QualityScore {                                                         // quality_scores
  concept_id: string; name: string; n_words: number;
  coherence: number; distinctiveness: number; topic_alignment: number; doc_share: number;
}
export interface Recommendation {                                                       // recommendations / recommendation
  id: string;
  type: "merge" | "split" | "move_word" | "remove_word" | "remove_concept" | "add_word";
  concepts: string[];
  words: string[];
  reason: string;
  priority: number;
  new_name?: string;
}
export interface TargetRegion { x0: number; y0: number; x1: number; y1: number; words: string[] } // target_region
export interface RecommendResult {
  quality_scores: QualityScore[];
  recommendations: Recommendation[];
  recommendation: Recommendation | null;
  target_region: TargetRegion | null;
}
