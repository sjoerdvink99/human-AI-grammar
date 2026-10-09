// Typed application state, named after the design's identifiers (without version suffix).

/** automotive_feedback: consumer comments and critic reviews about car models */
export interface FeedbackRecord {
  id: string;
  carId: string;
  source: "consumer" | "critic";
  text: string;
}

/** car_images / recommended_images / generated_images / uploaded_images items */
export interface ImageItem {
  id: string;
  kind: "dataset" | "generated" | "uploaded";
  name: string;
  file: string; // file name inside data/images
  mime: "image/svg+xml" | "image/png" | "image/jpeg";
  carId?: string;
  prompt?: string; // generated: the prompt that produced it
  round?: number; // generated: refinement round
}

export interface Car {
  id: string;
  name: string;
  bodyStyle: string;
  imageId: string;
}

/** kansei_words (versions 1–4) during offline preparation */
export interface KanseiCandidate {
  word: string;
  count: number; // number of feedback records mentioning it
  carIds: string[];
  mergedFrom?: string[]; // set by model_1 modify (consolidation)
  keep: boolean; // set by human select
}

export interface PrepState {
  stage: "empty" | "extracted" | "filtered" | "consolidated" | "built";
  extracted: KanseiCandidate[]; // kansei_words_1
  filtered: KanseiCandidate[]; // kansei_words_2
  consolidated: KanseiCandidate[]; // kansei_words_3 (kansei_words_4 = consolidated with keep flags)
  recordWords: Record<string, string[]>; // feedback record id -> extracted words
  minCount: number; // tool_1 select frequency threshold
  log: string[];
}

/** semantic_network: words ↔ words and words ↔ cars */
export interface SemanticNetwork {
  words: { word: string; count: number; embedding: number[] }[];
  cars: Car[];
  wordCar: { word: string; carId: string; weight: number }[];
  wordWord: { a: string; b: string; weight: number }[];
  builtAt: string;
}

/** reference_features / imported_features / candidate_features item */
export interface Feature {
  id: string;
  component: string; // e.g. "headlights"
  shape: string;
  color: string;
  texture: string;
  sourceImageId?: string;
}

/** thinking_map: tree of explored words, references, generated designs */
export type MapNodeType = "word" | "image" | "feature" | "group";
export interface MapNode {
  id: string;
  parentId: string | null;
  type: MapNodeType;
  label: string;
  imageId?: string;
  feature?: Feature;
  rationale?: string;
  role?: "suggested" | "root" | "recommended" | "generated" | "uploaded" | "imported";
}
export interface ThinkingMap {
  version: number;
  nodes: MapNode[];
}

export type ComparisonMode = "general" | "shape" | "color" | "texture";

export interface LayoutPoint {
  imageId: string;
  x: number;
  y: number;
}

export interface RelevanceResult {
  imageId: string;
  keyword: string;
  grid: number; // grid x grid patches
  patchRelevance: number[]; // patch_relevance
  heatmapSvg: string; // relevance_heatmap
}

export interface PromptVersion {
  round: number;
  text: string;
  source: "suggested" | "designer";
}

export interface AppState {
  prep: PrepState;
  network: SemanticNetwork | null;
  images: ImageItem[];
  map: ThinkingMap;
  mapHistory: ThinkingMap[]; // earlier versions kept
  recommendedImageIds: string[];
  kanseiPath: string[]; // kansei_path (last chosen)
  referenceFeatures: Feature[]; // reference_features
  importedFeatures: Feature[]; // imported_features
  candidateFeatures: Feature[]; // candidate_features
  importedFeatureSelection: Feature[]; // imported_feature_selection
  suggestedPrompt: string | null;
  prompts: PromptVersion[]; // prompt_1, prompt_2, … (kept for comparison)
  generatedImageIds: string[]; // generated_images, all rounds
  round: number;
  textEmbeddings: Record<string, number[]>; // model_2 cache (focus_embedding etc.)
}
