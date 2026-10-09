// Typed representations, named after the design identifiers (version suffix dropped).

/** page_images: one rendered page. */
export interface PageImage {
  page: number; // 0-based
  dataUrl: string;
  width: number; // pixels of the rendered bitmap
  height: number;
}

/** word_positions: where each word sits on the page (normalized 0..1 coordinates, origin top-left). */
export interface WordPosition {
  index: number;
  page: number;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Offsets of this word in document_text. */
  charStart: number;
  charEnd: number;
}

export interface PreparedDocument {
  name: string;
  pageImages: PageImage[];
  documentText: string;
  wordPositions: WordPosition[];
}

export interface StrokePoint { x: number; y: number; t: number; p: number }

/** pen_strokes: one pen mark. */
export interface PenStroke {
  id: string;
  page: number;
  points: StrokePoint[];
}

export interface BBox { x: number; y: number; w: number; h: number }

/** annotation_clusters: strokes grouped by place and time. */
export interface AnnotationCluster {
  id: string;
  page: number;
  strokeIds: string[];
  bbox: BBox;
  /** confirmed_purpose once the reviewer confirmed it. */
  purpose?: string;
}

/** stroke_types: fixed category set. */
export const STROKE_TYPES = [
  'underline',
  'strikethrough',
  'circle',
  'bracket',
  'margin_mark',
  'arrow',
  'scribble',
  'dot',
] as const;
export type StrokeType = (typeof STROKE_TYPES)[number];

/** annotated_text */
export interface AnnotatedText {
  marked: string;
  context: string;
  wordIndices: number[];
}

/** annotation_images */
export interface AnnotationImages {
  closeUp: string;
  context: string;
}

/** annotation_history entry (persisted on the server). */
export interface HistoryEntry {
  id: string;
  strokeTypes: StrokeType[];
  annotatedText: string;
  purpose: string;
  createdAt: string;
}

/** suggested_annotations: model_2 output item. */
export interface SuggestedAnnotation {
  sentence: string;
  target_words?: string;
  feedback: string;
}

/** rating */
export type Rating = 'accept' | 'helpful' | 'reject';

export interface Reply { id: string; text: string; createdAt: string }

/** located_annotations: a suggestion found on the page. */
export interface LocatedAnnotation {
  id: string;
  sentence: string;
  targetWords?: string;
  feedback: string;
  /** Word indices of the whole sentence and of the highlighted span. */
  sentenceWordIndices: number[];
  highlightWordIndices: number[];
  page: number;
  match: 'exact' | 'fuzzy';
  matchScore: number;
  purpose: string;
  sourceClusterId: string;
  rating?: Rating;
  /** feedback_thread replies */
  replies: Reply[];
}

/** highlights: one visual overlay per located annotation. */
export interface PageRect extends BBox { page: number }

export interface Highlight {
  annotationId: string;
  rects: PageRect[];
  color: 'pending' | 'accept' | 'helpful';
}

/** scrollbar markers */
export interface ScrollMarker {
  id: string;
  kind: 'manual' | 'assistant' | 'accept' | 'helpful';
  /** Position along the full document, 0..1. */
  position: number;
  page: number;
  y: number;
  label: string;
}
