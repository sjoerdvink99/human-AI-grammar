// Typed application state, named after the design's identifiers (without version suffix).

/** direct_evaluator / pairwise_evaluator: selection categorical — one judge model from a fixed set. */
export const EVALUATORS = [
  { id: 'haiku', label: 'Claude Haiku (fast)' },
  { id: 'sonnet', label: 'Claude Sonnet (balanced)' },
  { id: 'opus', label: 'Claude Opus (strongest)' },
] as const;
export type EvaluatorId = (typeof EVALUATORS)[number]['id'];
export const isEvaluatorId = (v: unknown): v is EvaluatorId =>
  EVALUATORS.some((e) => e.id === v);

/** direct_context / pairwise_context: artifact record — named context variables. */
export interface ContextVar {
  name: string;
  value: string;
}

/** One answer option of a direct-assessment criterion. */
export interface CriteriaOption {
  name: string;
  description: string;
}

/** direct_criteria: instruction record. */
export interface DirectCriteria {
  name: string;
  description: string;
  options: CriteriaOption[];
}

/** pairwise_criteria: instruction record. */
export interface PairwiseCriteria {
  name: string;
  description: string;
}

/** direct_requests / direct_reordered_requests: instruction record (one per response). */
export interface DirectRequest {
  responseIndex: number;
  response: string;
  context: ContextVar[];
  criteria: DirectCriteria;
  /** Order in which options are presented to the judge. */
  optionOrder: string[];
  evaluator: EvaluatorId;
}

/** pairwise_requests / pairwise_reversed_requests: instruction record (one per pair). */
export interface PairwiseRequest {
  pairIndex: number;
  /** Original response indices shown as A and B, in presentation order. */
  shown: [number, number];
  responseA: string;
  responseB: string;
  context: ContextVar[];
  criteria: PairwiseCriteria;
  evaluator: EvaluatorId;
}

/** direct_scores: evaluation numeric — score per option name, 0..1. */
export type OptionScores = Record<string, number>;
/** pairwise_scores: evaluation numeric — score for A and B, 0..1. */
export interface PairScores {
  A: number;
  B: number;
}

/** direct_results: evaluation tabular. */
export interface DirectResultRow {
  responseIndex: number;
  response: string;
  expected: string | null;
  judgment: string;
  reorderedJudgment: string;
  positionalBias: boolean;
  agreement: boolean | null;
  explanation: string;
  scores: OptionScores;
  reorderedScores: OptionScores;
}
export interface DirectResults {
  rows: DirectResultRow[];
  summary: { total: number; withExpected: number; agreements: number; positionalBias: number };
}

/** pairwise_results: evaluation tabular. */
export interface PairwiseResultRow {
  responseIndex: number;
  response: string;
  wins: number;
  rank: number;
  expectedRank: number | null;
  agreement: boolean | null;
}
export interface PairwisePairRow {
  pair: [number, number];
  winner: number;
  reversedWinner: number;
  positionalBias: boolean;
  explanation: string;
  scores: PairScores;
  reversedScores: PairScores;
}
export interface PairwiseResults {
  rows: PairwiseResultRow[];
  pairs: PairwisePairRow[];
  summary: { total: number; withExpected: number; agreements: number; positionalBias: number };
}

/** direct_criteria_json / pairwise_criteria_json: artifact record (canonical export). */
export type CriteriaJson =
  | { format: 'system-x-criteria'; version: 1; mode: 'direct'; criteria: DirectCriteria }
  | { format: 'system-x-criteria'; version: 1; mode: 'pairwise'; criteria: PairwiseCriteria };

/** example_cases: artifact record. */
export type ExampleCase =
  | {
      id: string;
      title: string;
      summary: string;
      mode: 'direct';
      criteria: DirectCriteria;
      responses: string[];
    }
  | {
      id: string;
      title: string;
      summary: string;
      mode: 'pairwise';
      criteria: PairwiseCriteria;
      responses: string[];
    };

/** Streamed progress events from a run. */
export type RunEvent =
  | { type: 'step'; step: string; status: 'start' | 'done' }
  | { type: 'item'; step: string; index: number; value: unknown }
  | { type: 'results'; value: unknown }
  | { type: 'error'; message: string };
