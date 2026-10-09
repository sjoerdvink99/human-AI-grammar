// Typed application state, named after the design identifiers (see PLAN.md).

/** r1 (artifact record)* — one library item; `image` is r2 (artifact visual)*. */
export interface LibraryItem {
  id: string;
  title: string;
  description: string;
  creator: string;
  year: number;
  medium: string;
  image: string; // URL of the r2 image
}

/** r3 (artifact language)* — a concept keyword candidate, tracked through versions r3_1..r3_4. */
export interface KeywordCandidate {
  keyword: string;
  itemIds: string[]; // items the keyword was extracted from
  count: number;
}

/** r4 (artifact graph) — concept graph linking keywords to library items. */
export interface ConceptGraph {
  keywords: { id: string; label: string; itemIds: string[] }[];
  items: { id: string }[];
  links: { source: string; target: string; kind: 'keyword-item' | 'keyword-keyword'; weight: number }[];
}

export const ASPECTS = ['color', 'composition', 'style', 'mood', 'subject', 'typography'] as const;
export type Aspect = (typeof ASPECTS)[number];

/** r14 / r16 / r23 (artifact record)* — a design attribute extracted from an image. */
export interface Attribute {
  aspect: Aspect;
  value: string;
}

export type MindNodeKind = 'brief' | 'idea' | 'image' | 'attribute';
export type ImageSource = 'library' | 'generated' | 'upload';

/** One node of r6 (artifact graph), the mind map. */
export interface MindNode {
  id: string;
  parentId: string | null;
  kind: MindNodeKind;
  text: string; // idea text, image caption, or attribute value
  image?: string; // image URL for image nodes
  source?: ImageSource;
  libraryItemId?: string;
  attribute?: Attribute;
  concepts?: string[]; // r9 concepts that led to this idea
}

/** r6 (artifact graph). `version` increments on every tool_2 compose. */
export interface MindMap {
  version: number;
  nodes: MindNode[];
}

/** One generation round: r18 prompt + r19 images. Earlier rounds are kept (P7 loop). */
export interface GenerationRound {
  id: string;
  prompt: string; // r18
  images: string[]; // r19 image URLs
  createdAt: number;
}

export interface Workspace {
  library: {
    items: LibraryItem[]; // r1 + r2
    keywords: KeywordCandidate[]; // r3 latest version
    keywordStage: 0 | 1 | 2 | 3 | 4; // which r3 version is held
    selectedKeywords: string[]; // r3_4 (human select)
    conceptGraph: ConceptGraph | null; // r4
  };
  brief: string; // r5
  mindMap: MindMap; // r6
  recipe: Attribute[]; // r16
  promptDraft: string; // r17
  prompt: string; // r18 (current, editable)
  rounds: GenerationRound[]; // r19 per round
}

/** r27 (artifact spatial) entry. */
export interface SpacePoint {
  image: string;
  source: ImageSource;
  x: number;
  y: number;
}

/** P7 result: r31 patches, r33 scores and r34 heatmap grid. */
export interface AttributionResult {
  grid: number; // patches per side
  patches: string[]; // r31 image URLs
  scores: number[]; // r33 cosine similarity per patch
  heat: number[]; // r34 normalized 0..1 per patch
}
