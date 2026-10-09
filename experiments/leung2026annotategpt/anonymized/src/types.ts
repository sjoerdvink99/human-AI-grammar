// Typed state, named after the design's identifiers.

/** r1: artifact language — the source document */
export type SourceDoc = { kind: 'pdf'; name: string; data: ArrayBuffer } | { kind: 'text'; name: string; text: string };

/** r2*: artifact visual — one rendered page image */
export interface PageImage {
  page: number; // 1-based
  width: number; // page units
  height: number;
  canvas: HTMLCanvasElement; // rendered at RENDER_SCALE
}

/** r4*: artifact record — one word with its box in page units */
export interface WordRecord {
  i: number; // global index
  text: string;
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  line: number; // global line index
}

/** r2* + r3 + r4* produced by process 1's tool translate */
export interface DocModel {
  name: string;
  pages: PageImage[]; // r2*
  fullText: string; // r3 (with [[page N]] markers)
  words: WordRecord[]; // r4*
  renderScale: number;
}

export interface Pt {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PenTool = 'pen' | 'highlighter';

/** r5*: artifact spatial — one ink stroke */
export interface Stroke {
  id: string;
  page: number;
  tool: PenTool;
  points: Pt[];
  t0: number;
  t1: number;
}

/** r6*: artifact spatial — composed ink group (one user annotation) */
export interface InkGroup {
  id: string;
  page: number;
  strokeIds: string[];
  bbox: Rect;
  purposeId?: string;
}

/** r9: label categorical — mark type per stroke */
export const MARK_LABELS = ['underline', 'strikethrough', 'circle', 'highlight', 'margin', 'freeform'] as const;
export type MarkLabel = (typeof MARK_LABELS)[number];

/** state of process 2 for a selected group (r8): r9*, r10*, r11, r12*, r13* */
export interface Analysis {
  groupId: string; // r8
  labels: { strokeId: string; label: MarkLabel }[]; // r9*
  crops: string[]; // r10* (data URLs)
  markedText: string; // r11
  markedWordIdx: number[];
  context: string[]; // r12*
  suggestions?: { purpose: string; explanation: string }[]; // r13*
  suggestStatus: 'idle' | 'loading' | 'done' | 'error';
  suggestError?: string;
}

/** r7*: artifact language — confirmed purposes; r14 is the newest one's text */
export interface Purpose {
  id: string;
  text: string; // r14 instruction language
  sourceGroupId: string;
  sourceQuote: string;
  markType: MarkLabel;
  findStatus: 'idle' | 'loading' | 'done' | 'error';
  findError?: string;
  unmatched: number; // r15 entries that could not be anchored
}

/** r15*: artifact record — model_2 output before anchoring */
export interface FoundPassage {
  quote: string;
  page: number;
  reason: string;
}

/** r16* / r21*: artifact record — AI annotation anchored in the document */
export interface AIAnnotation {
  id: string;
  purposeId: string;
  quote: string;
  reason: string;
  page: number;
  wordIdx: number[];
  rects: Rect[]; // one per line, page units
  markType: MarkLabel;
  status: 'pending' | 'accepted' | 'rejected'; // r20 evaluation categorical
}

/** r25: artifact record — a note composed on an AI annotation */
export interface NoteRecord {
  id: string;
  annotationId: string;
  quote: string; // r23
  note: string; // r24
  page: number;
  purpose: string;
  created: string;
}

export const uid = (p: string) => `${p}_${Math.random().toString(36).slice(2, 9)}`;
