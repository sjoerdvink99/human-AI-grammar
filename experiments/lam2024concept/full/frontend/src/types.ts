// Typed representations mirrored from backend/concept_induction/types.py

export interface Doc { id: string; text: string; meta: Record<string, string> }

export interface Settings {
  text_col: string; id_col: string; seed: string;
  quotes_per_doc: number; bullets_per_doc: number; max_examples_per_round: number;
  min_cluster_size: number; max_concepts_per_round: number;
  score_threshold: number; generic_threshold: number;
  batch_size: number; parallel_calls: number;
  model_1: string; model_2: string; model_4: string;
}

export interface Concept {
  id: string; name: string; criteria: string; examples: string[];
  origin: "induced" | "custom" | "merged" | "split" | "edited";
  round: number; history: { name: string; criteria: string; n_matches: number }[];
}

export type SliceOp = "equals" | "not_equals" | "contains" | "gt" | "lt" | "matches" | "not_matches";
export interface Filter { field: string; op: SliceOp; value: string }
export interface Slice { id: string; name: string; filters: Filter[] }

export interface Prevalence {
  counts: Record<string, Record<string, number>>;
  slice_sizes: Record<string, number>;
  concept_totals: Record<string, number>;
  n_docs: number;
}

export interface AppState {
  dataset_name: string; columns: string[]; n_docs: number; docs: Doc[];
  settings: Settings; concepts: Concept[]; slices: Slice[];
  matches: Record<string, Record<string, number>>;
  prevalence: Prevalence; rounds: number;
  last_round: { round?: number; n_examples?: number; n_bullets?: number; n_clusters?: number; n_new_concepts?: number; n_uncovered_next?: number };
  n_induction_examples: number | null;
}

export interface Job {
  id: number; kind: string | null; status: "idle" | "running" | "done" | "error";
  messages: { t: number; msg: string }[]; error: string | null; result: unknown;
}

export interface ConceptSpec { name: string; criteria: string }

export interface Subconcept { doc_id: string; text: string; quotes: string[] }

export interface ConceptDetailData {
  concept: Concept & { subconcepts: Subconcept[] };
  provenance: { subconcepts: Subconcept[]; examples: string[]; origin: string; round: number; history: Concept["history"] };
  matching_examples: { doc_id: string; text: string; meta: Record<string, string>; score: number; match: number; rationale: string; quote: string }[];
  prevalence: { histogram: { score: number; count: number }[]; n_matches: number; n_scored: number; by_slice: { slice_id: string; name: string; count: number; size: number }[] };
}

export interface SliceDetailData {
  slice: Slice;
  examples: { doc_id: string; text: string; meta: Record<string, string>; scores: Record<string, number | null> }[];
  prevalence: { concept_id: string; name: string; count: number }[];
  size: number;
}

export type Normalization = "none" | "concept" | "slice";
