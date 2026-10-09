// Client-side types mirroring the design's representations.

export interface Code { id: string; name: string; description: string; color: string }
export interface Codebook { version: number; codes: Code[] }

export type ElementT = { t: 'word' | 'lemma' | 'soft' | 'pos' | 'ent' | 'wild'; v: string };

/** candidate_patterns / prediction_patterns */
export interface Pattern {
  id: string;
  codeId: string;
  key: string;
  elements: ElementT[];
  tp: number;
  fp: number;
  unlabelledMatches?: number;
  precision: number;
  recall: number;
  f1: number;
  score: number;
  evidence?: boolean;
  pinned?: boolean;
}

export interface Span { start: number; end: number }
/** matched_spans */
export interface MatchedSpan extends Span { codeId: string; key: string }
/** evidence_span */
export interface Evidence extends Span { reviewId: string; codeId: string; polarity: 1 | -1 }

/** code_predictions shown as recommendations */
export interface Recommendation { codeId: string; prob: number; keys: string[] }

export interface ReviewView {
  id: string;
  text: string;
  annotations: { codeId: string; label: 1 | -1 }[];
  evidence: Evidence[];
  recommendations: Recommendation[];
  spans: MatchedSpan[];
}

export interface HistoryEntry {
  round: number;
  at: string;
  trigger: string;
  nAnnotations: number;
  perCode: Record<string, { patterns: string[]; trainAccuracy: number | null; nPos: number; nNeg: number }>;
}

export interface AppState {
  datasetName: string | null;
  codebook: Codebook;
  codebookVersions: { version: number; at: string; names: string[] }[];
  reviews: ReviewView[];
  model: {
    round: number;
    trainedAt: string | null;
    trigger: string | null;
    candidates: Record<string, Pattern[]>;
    prediction: Record<string, Pattern[]>;
    weights: Record<string, { bias: number; w: Record<string, number> }>;
    history: HistoryEntry[];
  };
  curation: { pins: { codeId: string; key: string }[]; removed: { codeId: string; key: string }[] };
  softMatch: Record<string, string[]>;
  sinceTrain: number;
  retrainEvery: number;
  lastEvidence: { codeId: string; reviewId: string; polarity: number; start: number; end: number; keys: string[] } | null;
}

/** semantic_groups / prediction_groups / pattern_groups */
export interface Group { id: string; label: string; reviewIds: string[]; patterns?: string[]; codeId?: string | null }

export type GroupMode = 'none' | 'semantic' | 'prediction' | 'pattern';
export type RankingStrategy = 'positive' | 'negative' | 'uncertain';

/** A filter on the data table: matching_items (process 6) or revised_matches (process 5). */
export interface ItemFilter { kind: 'pattern' | 'softmatch'; key: string; items: { reviewId: string; spans: Span[] }[] }
