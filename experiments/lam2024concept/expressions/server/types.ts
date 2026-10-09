// Typed application state, named after the design's identifiers (without version).

/** dataset: one row of the uploaded table. */
export interface Doc {
  id: string;
  text: string;
  meta: Record<string, string>;
}

export type ModelRole = 'model_1' | 'model_2' | 'model_4';

/** settings: instruction record that configures a concept-induction run. */
export interface Settings {
  textColumn: string;
  idColumn: string;
  sliceColumns: string[];
  /** Optional focus that steers distillation and synthesis (e.g. "safety concerns"). */
  seed: string;
  /** Number of documents sampled as induction examples per round. */
  maxInductionExamples: number;
  /** Number of induction rounds (loop P2 -> P1 end state). */
  iterations: number;
  /** Max concepts model_2 may propose per cluster. */
  conceptsPerCluster: number;
  /** Max bullets per document. */
  bulletsPerDoc: number;
  /** Score in [0,1] at or above which a document matches a concept. */
  threshold: number;
  models: Record<ModelRole, string>;
  randomSeed: number;
}

/** concepts: a named, scoreable concept with an inclusion criterion. */
export interface Concept {
  id: string;
  name: string;
  /** Inclusion criterion phrased as a yes/no question about one document. */
  prompt: string;
  /** Doc ids of representative examples (from the source cluster). */
  exampleIds: string[];
  /** Bullets the concept was synthesized from (provenance). */
  sourceBullets: string[];
  source: 'induced' | 'custom' | 'merged' | 'split' | 'edited';
  round: number;
  version: number;
}

/** concept_judgments: one model_1 evaluation of one doc against one concept. */
export interface Judgment {
  conceptId: string;
  docId: string;
  /** A = strongly agree ... E = strongly disagree that the doc matches. */
  answer: 'A' | 'B' | 'C' | 'D' | 'E';
  rationale: string;
  highlight: string;
}

/** concept_scores: concept id -> doc id -> score in [0,1]. */
export type Scores = Record<string, Record<string, number>>;
/** concept_matches: concept id -> doc id -> 0/1. */
export type Matches = Record<string, Record<string, 0 | 1>>;

export interface Bullet {
  docId: string;
  text: string;
}

/** slice_filter: how a slice selects documents. */
export type SliceFilter =
  | { kind: 'all' }
  | { kind: 'meta'; column: string; value: string }
  | { kind: 'text'; contains: string }
  | { kind: 'concept'; conceptId: string; matched: boolean };

/** slices: a named subset of the dataset. */
export interface Slice {
  id: string;
  label: string;
  filter: SliceFilter;
  custom: boolean;
}

/** prevalence: one matrix cell. */
export interface PrevalenceCell {
  conceptId: string;
  sliceId: string;
  count: number;
  sliceSize: number;
  conceptTotal: number;
}

export interface RoundLog {
  round: number;
  inductionExamples: string[];
  pooledBullets: Bullet[];
  clusterMemberships: number[];
  proposedConcepts: Concept[];
}

export interface Session {
  datasetName: string;
  columns: string[];
  rawRows: Record<string, string>[];
  dataset: Doc[];
  settings: Settings;
  inductionExamples: string[];
  concepts: Concept[];
  quotes: Record<string, string[]>;
  judgments: Judgment[];
  scores: Scores;
  matches: Matches;
  slices: Slice[];
  rounds: RoundLog[];
  status: { running: boolean; step: string; log: string[]; error?: string };
}
