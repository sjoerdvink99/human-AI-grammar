// Shared types. Names follow the design's identifiers (without version suffix).

/** dataset: artifact tabular */
export interface Dataset {
  columns: string[];
  rows: Row[];
}
/** input / forecast_inputs / range_inputs: artifact record */
export type Row = Record<string, string>;

/** One labelled span of text. text = artifact language, state = label categorical. */
export interface Segment {
  text: string;
  state: string;
}

/** A generated (or assigned) verbalisation: generated_text + generated_states etc. */
export interface Candidate {
  segments: Segment[];
  /** true when the state sequence is a START→END path in the constraint graph used */
  valid: boolean;
  problems: string[];
}

/** constraint_graph: artifact graph over states. */
export interface ConstraintGraph {
  nodes: string[]; // includes START and END
  edges: [string, string][];
}

/** beam_tree: artifact graph — prefix tree of state sequences. */
export interface BeamNode {
  id: string;
  state: string;
  /** state path from root to this node (excluding START) */
  path: string[];
  /** indices of the candidates passing through this node */
  candidates: number[];
  children: BeamNode[];
}

/** field_ranges: instruction record — allowed values per field. */
export type FieldRanges = Record<string, string[]>;

export const START = 'START';
export const END = 'END';
export const OTHER = 'other';
