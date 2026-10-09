// Application state, named after the design's identifiers (without version suffix).

/** r1 item (artifact language) + its row in r2 (artifact tabular). */
export interface Doc {
  id: string;
  text: string;
  meta: Record<string, string>;
}

/** r4 (artifact tabular): document-term matrix row. */
export interface FeatureRow {
  id: string;
  tfidf: Record<string, number>;
}

/** r8 (artifact tabular): training-set row. */
export interface TrainingRow {
  id: string;
  text: string;
  label: string;
  rationale: string[]; // terms the human said justify the label (from r17)
  avoid: string[]; // terms the human said the classifier must not use (from r17)
  source: "seed" | "teach";
}

/** r9 (artifact formal), versioned. */
export interface ClassifierVersion {
  version: number;
  dsl: string;
  notes: string;
  trainedOn: number; // r8 version it was trained on
  trainingSize: number; // rows in that r8 version
  createdAt: string;
}

/** r10 (artifact record): unlabeled pool. */
export interface PoolRecord {
  size: number;
  items: { id: string; top: string; margin: number }[];
}

/** r11 (artifact record): the next instance. */
export interface InstanceRecord {
  id: string;
  text: string;
  meta: Record<string, string>;
  reason: string; // why the sampler picked it
}

/** r13 (evaluation numeric). */
export interface Evaluation {
  probabilities: Record<string, number>;
  confidence: number; // classifier probability of r12
  agreesWithClassifier: boolean;
  classifierTop: string;
  tie: boolean; // classifier cannot separate the top labels
}

/** r14 item (artifact record). */
export interface ExplanationItem {
  term: string;
  label: string;
  weight: number;
  supports: boolean; // does it push towards r12?
}

/** r15 (instruction record): the question shown to the human. */
export interface QuestionRecord {
  instanceId: string;
  prompt: string;
  options: string[];
  suggested: string; // r12
  modelReason: string;
  classifierVersion: number;
}

/** r17 (instruction record): feature feedback. */
export interface FeedbackRecord {
  rationale: string[];
  avoid: string[];
  note: string;
}

/** r18 (artifact categorical). */
export type FeedbackOutcome = "confirmed" | "corrected" | "new_label";

export interface TeachRound {
  instance: InstanceRecord; // r11
  prediction: string; // r12
  evaluation: Evaluation; // r13
  explanation: ExplanationItem[]; // r14*
  question: QuestionRecord; // r15
  answer?: string; // r16
  feedback?: FeedbackRecord; // r17
  outcome?: FeedbackOutcome; // r18
}

export interface AppState {
  documents: Doc[]; // r1* + r2
  columns: string[]; // r2 columns besides text
  selection: string[]; // r3*
  features: FeatureRow[]; // r4
  seedBatch: string[]; // r5 (row ids of r2)
  batchInstruction: string; // r6
  seedLabels: Record<string, string>; // r7*
  trainingSet: TrainingRow[]; // r8 (latest)
  trainingSetVersion: number;
  classifiers: ClassifierVersion[]; // r9 history
  pool: PoolRecord | null; // r10
  current: TeachRound | null; // r11..r18 of the active round
  rounds: TeachRound[]; // finished rounds
  featureLabels: Record<string, string>; // r22*
}

export function emptyState(): AppState {
  return {
    documents: [],
    columns: [],
    selection: [],
    features: [],
    seedBatch: [],
    batchInstruction: "",
    seedLabels: {},
    trainingSet: [],
    trainingSetVersion: 0,
    classifiers: [],
    pool: null,
    current: null,
    rounds: [],
    featureLabels: {},
  };
}
