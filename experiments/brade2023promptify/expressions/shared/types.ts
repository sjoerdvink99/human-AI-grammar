// Typed representations from design.json. Names follow the design identifiers without versions.

/** generation_settings: instruction record (P8 human specify) */
export interface GenerationSettings {
  numImages: number; // 1..6
  aspect: 'square' | 'landscape' | 'portrait';
  detail: 'low' | 'medium' | 'high';
  seed: number; // variation seed, shown to the generator
}

export const DEFAULT_SETTINGS: GenerationSettings = { numImages: 4, aspect: 'square', detail: 'medium', seed: 42 };

/** One element of images*: artifact visual */
export interface GeneratedImage {
  id: string;
  svg: string;
  prompt: string; // image_prompt used
  negative: string; // negative_prompt used
  seed: number;
  createdAt: number;
}

/** subject_history: artifact record */
export interface SubjectRound {
  kind: 'expand' | 'steer';
  atomicSubject: string;
  steering?: string;
  query: string; // subject_query or JSON of steered_subject_query
  suggestions: string[];
  at: number;
}
export interface SubjectHistory {
  rounds: SubjectRound[];
}

/** steered_subject_query: instruction record */
export interface SteeredSubjectQuery {
  atomicSubject: string;
  currentSubject: string;
  previousSuggestions: string[];
  steering: string;
}

/** integration_examples*: few-shot examples for modifier integration */
export interface IntegrationExample {
  prompt: string;
  modifier: string;
  result: string;
}

/** image_modifier_sets*: artifact record */
export interface ImageModifierSet {
  id: string;
  cluster: number;
  modifiers: string[];
}

/** cluster_modifier_sets* / unique_cluster_modifier_sets*: artifact record */
export interface ClusterModifierSet {
  cluster: number;
  modifiers: string[];
}

export interface Point {
  x: number;
  y: number;
}
