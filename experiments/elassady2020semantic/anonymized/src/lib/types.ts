// Typed application state. Names follow the design identifiers (r1 … r25).

/** r1 (artifact language)* with r2 (artifact numeric)* attached as `attrs`. */
export interface Doc {
  id: string;
  text: string;
  /** r2: numeric attributes of the document */
  attrs: Record<string, number>;
}

/** r3 (artifact language)*: candidate key phrase mined from r1. */
export interface Phrase {
  phrase: string;
  docFreq: number;
  score: number;
}

/** r4 (artifact language)*: concept extracted by model_1. */
export interface Concept {
  id: string;
  name: string;
  description: string;
  keywords: string[];
}

/** r5 (artifact numeric)*: concept weights + doc × concept score matrix. */
export interface ConceptFeatures {
  conceptIds: string[];
  /** human-tuned weight per concept (0 disables the concept). r5_1 has all 1s. */
  weights: number[];
  /** scores[docIndex][conceptIndex] in [0, 1] */
  scores: number[][];
}

/** r6 (evaluation numeric)*: quality of one concept. */
export interface ConceptQuality {
  conceptId: string;
  coverage: number; // fraction of docs with score > 0
  distinctiveness: number; // 1 - mean |cosine| with the other concepts' columns
}

/** r7 (artifact spatial)*: one 2D position per document, normalised to [0, 1]. */
export interface Point {
  x: number;
  y: number;
}

/** r8 (artifact graph): root → clusters → documents. */
export interface ClusterTree {
  clusters: { id: number; name: string; docIds: string[] }[];
}

/** r9 (artifact numeric)*: training set for model_2. */
export interface TrainingSet {
  featureNames: string[];
  X: number[][];
  y: number[];
  docIds: string[];
}

/** r10 (artifact graph): decision tree. */
export interface DTNode {
  id: string;
  /** class counts at this node, keyed by cluster id */
  counts: Record<number, number>;
  prediction: number;
  docIds: string[];
  split?: { feature: number; featureName: string; threshold: number };
  left?: DTNode; // feature <= threshold
  right?: DTNode; // feature > threshold
}

/** r16 (artifact language)*: a highlighted passage of a document. */
export interface Highlight {
  start: number;
  end: number;
  conceptId: string;
  keyword: string;
}

/** r18 (instruction categorical): cluster edit. */
export type ClusterEditOp = { kind: 'move'; to: number } | { kind: 'new' };

/** r20 / r21 (instruction record): a suggested cluster reassignment. */
export interface Suggestion {
  docId: string;
  from: number;
  to: number;
  confidence: number;
  rule: string;
}

/** r24 (instruction categorical): layout x-axis. */
export type LayoutMode = { kind: 'concepts' } | { kind: 'attr'; attr: string };
