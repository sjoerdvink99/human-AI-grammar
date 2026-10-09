// Representations from design.json. Names follow the design identifiers without versions.

export interface Point { x: number; y: number; t: number }
export interface Rect { x: number; y: number; w: number; h: number }

/** page_images: one rendered page (coordinates of everything else are in this page's pixel space). */
export interface PageImage { page: number; src: string; width: number; height: number }

/** word_positions: one word and where it sits on its page. */
export interface Word { i: number; text: string; page: number; x: number; y: number; w: number; h: number; line: number }

/** Result of tool translate on document_1. */
export interface TranslatedDocument {
  title: string;
  pageImages: PageImage[];
  /** document_text: the words joined with spaces/newlines. */
  documentText: string;
  wordPositions: Word[];
}

/** pen_strokes */
export interface Stroke { id: string; page: number; points: Point[]; t0: number; t1: number }

/** annotation_clusters: strokes grouped into one annotation. */
export interface Cluster { id: string; page: number; strokeIds: string[]; bbox: Rect; lastT: number }

/** stroke_types (label categorical) */
export const STROKE_TYPES = ['underline', 'strikethrough', 'circle', 'bracket', 'margin_note', 'mark'] as const;
export type StrokeType = (typeof STROKE_TYPES)[number];

/** annotation_history entry */
export interface HistoryEntry { id: string; text: string; strokeTypes: StrokeType[]; purpose: string; createdAt: string }

/** Result of tool extract in process 2. */
export interface ExtractedAnnotation {
  clusterId: string;
  annotationImages: string[];
  annotatedText: string;
  wordIndices: number[];
  strokeTypes: StrokeType[];
}

/** confirmed_purpose */
export interface Purpose { id: string; text: string; color: string; sourceClusterId: string }

/** suggested_annotations (model_2 output) */
export interface SuggestedAnnotation { quote: string; explanation: string }

export type Rating = 'up' | 'down';

/** feedback_thread */
export interface ThreadMessage { author: 'ai' | 'reader'; text: string; at: string }

/** located_annotations / reviewed_annotations */
export interface LocatedAnnotation {
  id: string;
  purposeId: string;
  quote: string;
  explanation: string;
  wordStart: number;
  wordEnd: number;
  page: number;
  rects: (Rect & { page: number })[];
  rating?: Rating;
  thread: ThreadMessage[];
}
