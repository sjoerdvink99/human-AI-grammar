/** Types shared by server and client. Names follow the design identifiers. */

export interface GenerationSettings {
  batchSize: number; // 1..8
  aspect: 'square' | 'landscape' | 'portrait';
  variation: 'low' | 'medium' | 'high';
  seed: number;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

/** subject_history: artifact record */
export type SubjectHistory = ChatMessage[];

/** images: artifact visual (one item of the collection) */
export interface ImageItem {
  id: string;
  url: string;
  prompt: string;
  negativePrompt: string;
  settings: GenerationSettings;
  seed: number;
  createdAt: number;
}

/** image_layout: artifact spatial (base positions, before the spacing scale) */
export type ImageLayout = Record<string, { x: number; y: number }>;

/** cluster_memberships: label categorical */
export type ClusterMemberships = Record<string, number>;

/** image_modifier_sets / cluster_modifier_sets / unique_cluster_modifier_sets: artifact record */
export interface ImageModifierSet {
  imageId: string;
  caption: string;
  modifiers: string[];
}
export interface ClusterModifierSet {
  cluster: number;
  modifiers: { modifier: string; count: number }[];
}

export interface ImageModifiersResponse {
  caption: string; // image_caption
  matchedKeywords: string[]; // matched_keywords
  imageModifiers: string[]; // image_modifiers (matched, minus those already in the prompt)
}

export interface ClusterModifiersResponse {
  imageModifierSets: ImageModifierSet[];
  clusterModifierSets: ClusterModifierSet[];
  uniqueClusterModifierSets: ClusterModifierSet[];
}
