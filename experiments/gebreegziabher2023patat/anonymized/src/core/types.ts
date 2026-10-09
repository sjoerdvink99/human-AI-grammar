// Representations from design.json. Comments name the design identifier.

/** r1 dataset — artifact tabular */
export interface Row {
  id: string;
  text: string;
  extra: Record<string, string>;
}

/** r2 schema — artifact record (r2_2 after a schema edit) */
export interface Schema {
  name: string;
  description: string;
  textColumn: string;
  labels: string[];
}

/** r3 humanLabels — label record* */
export interface HumanLabel {
  rowId: string;
  label: string;
}

/** r4 primitives — artifact record* */
export interface Primitive {
  kind: 'word' | 'bigram';
  value: string;
  countsByLabel: Record<string, number>;
  docFreq: number; // number of rows in r1 containing it
}

export type LFSource = 'auto' | 'span' | 'user';

/** r5/r6/r10/r17/r18/r19 — labeling functions, artifact formal* */
export interface LabelingFunction {
  id: string;
  code: string; // DSL source, e.g. when word("refund") -> billing
  source: LFSource;
}

export interface LFStats {
  coverage: number; // fraction of r1 rows it fires on
  hits: number; // rows fired on
  labeledHits: number; // fired on human-labelled rows
  accuracy: number | null; // on human-labelled rows it fired on
}

/** r7/r11/r20 weights — artifact numeric */
export interface LabelModelWeights {
  labels: string[];
  lfIds: string[];
  /** weight of LF j (when it fires) toward its voted class */
  lfWeights: number[];
  bias: number[]; // per class
  trainedOn: number;
}

/** r8/r12/r21 predictions — label record* */
export interface Prediction {
  rowId: string;
  label: string;
  confidence: number;
  probs: number[];
  abstain: boolean; // no LF fired
}

/** r9 evidence — selection language*; r14 matchSpans — selection spatial* */
export interface Span {
  rowId: string;
  start: number;
  end: number;
  text: string;
  lfId?: string;
}

/** r28 lfVotes — label record* */
export interface Vote {
  rowId: string;
  lfId: string;
  label: string;
}

/** r22 embeddingAspect — instruction categorical */
export type EmbeddingAspect = 'tone' | 'intent' | 'topic';
/** r25 llmMode — instruction categorical */
export type LlmMode = 'zero-shot' | 'few-shot-3' | 'few-shot-all';
/** r27 aggregation — instruction categorical */
export type Aggregation = 'majority' | 'unanimous' | 'first-match';
/** r30 sortKey — instruction categorical */
export type SortKey = 'original' | 'uncertain-first' | 'confident-first' | 'disagreement' | 'label' | 'unlabeled-first';

/** r23 embeddings — artifact numeric* */
export interface Embedding {
  rowId: string;
  vector: number[];
}

/** r24 clusters / r26 llmLabels / r29 voteLabels — label record* */
export interface RowTag {
  rowId: string;
  label: string;
  note?: string;
}
