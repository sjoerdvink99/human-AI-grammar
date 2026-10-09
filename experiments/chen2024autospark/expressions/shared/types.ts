// Typed application state. Names follow the design identifiers (without version suffix).

/** automotive_feedback: artifact record */
export interface Feedback {
  id: string;
  carId: string;
  text: string;
  rating: number; // 1..5
}

/** Parametric description of a seed car (used to render its SVG). */
export interface CarSpec {
  body: 'sedan' | 'coupe' | 'suv' | 'hatchback' | 'roadster' | 'van' | 'pickup' | 'wagon';
  color: string;
  accent: string;
  length: number; // 0.8..1.15
  roof: number; // relative roof height 0.6..1.3
  wheel: number; // relative wheel size 0.8..1.3
  lights: 'round' | 'slim' | 'square';
  grille: 'small' | 'wide' | 'none';
  stance: number; // ride height 0.7..1.4
}

/** car_images / recommended_images / uploaded_images: artifact visual */
export interface CarImage {
  id: string;
  name: string;
  src: string; // URL served by backend (/media/...)
  kind: 'dataset' | 'uploaded' | 'generated';
  spec?: CarSpec;
}

/** kansei_words_1..4: artifact language (collection) */
export interface KanseiWord {
  word: string;
  count: number;
  feedbackIds: string[];
  /** words merged into this one by model_1 modify */
  variants?: string[];
  kept?: boolean; // human select (kansei_words_4)
}

/** semantic_network: artifact graph */
export interface SemanticNetwork {
  words: { word: string; count: number }[];
  cars: string[]; // car image ids
  wordEdges: { a: string; b: string; weight: number }[]; // co-occurrence within a review
  carEdges: { word: string; carId: string; weight: number }[]; // word mentioned in reviews of car
}

export type MapNodeType = 'root' | 'word' | 'image' | 'feature' | 'generated' | 'imported';

export interface MapNode {
  id: string;
  type: MapNodeType;
  label: string;
  imageId?: string; // for image / generated / imported
  featureId?: string; // for feature
  status?: 'suggested' | 'selected';
  round?: number; // expansion round that created it
}

/** thinking_map: artifact graph */
export interface ThinkingMap {
  version: number;
  nodes: MapNode[];
  edges: { source: string; target: string }[];
}

/** reference_features / imported_features / candidate_features: artifact record */
export interface DesignFeature {
  id: string;
  imageId: string;
  component: string; // e.g. "headlights"
  description: string; // e.g. "thin LED strip wrapping into fenders"
  kansei: string; // feeling it conveys
}

/** generated_images: artifact visual */
export interface GeneratedImage extends CarImage {
  kind: 'generated';
  prompt: string;
  round: number;
}

export type ComparisonMode = 'similarity' | 'style' | 'feeling';

export interface LayoutPoint {
  id: string;
  x: number;
  y: number;
  group: 'recommended' | 'generated';
}

export interface KanseiState {
  kanseiWords1: KanseiWord[];
  kanseiWords2: KanseiWord[];
  kanseiWords3: KanseiWord[];
  kanseiWords4: KanseiWord[];
}

export interface Session {
  feedback: Feedback[];
  carImages: CarImage[];
  kansei: KanseiState;
  semanticNetwork: SemanticNetwork | null;
  thinkingMap: ThinkingMap | null;
  thinkingMapHistory: ThinkingMap[];
  focusWord: string | null; // node id
  lastExpansion: { focus: string; related: string[]; suggested: string[] } | null;
  kanseiPath: string[]; // labels of kansei_path (root → selected node)
  kanseiPathNode: string | null;
  recommendedImages: { imageId: string; score: number }[];
  features: DesignFeature[]; // reference + imported features
  candidateFeatures: DesignFeature[];
  importedFeatureSelection: string[];
  suggestedPrompt: string | null;
  promptHistory: string[]; // prompt_1, prompt_2, ...
  generatedImages: GeneratedImage[];
  uploadedImages: CarImage[];
}
