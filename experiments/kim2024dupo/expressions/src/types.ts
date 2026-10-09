// Typed representations, named after the design identifiers (without version).

/** (data: artifact tabular) */
export type Row = Record<string, string | number | null>;
export type FieldType = 'quantitative' | 'nominal' | 'temporal';
export interface Field {
  name: string;
  type: FieldType;
}
export interface Data {
  name: string;
  fields: Field[];
  rows: Row[];
}

/** (chart_settings: instruction record) */
export interface ChartSettings {
  mark: 'bar' | 'line' | 'point' | 'area';
  x: string;
  y: string;
  color: string | null;
  aggregate: 'none' | 'sum' | 'mean' | 'count';
  title: string;
  width: number;
  height: number;
}

/** (target_device: instruction record) */
export interface TargetDevice {
  name: string;
  width: number;
  height: number;
}

/** Operation families that constraints can allow or forbid. */
export type OperationFamily =
  | 'transpose'
  | 'axis'
  | 'legend'
  | 'title'
  | 'layout'
  | 'data'
  | 'mark'
  | 'text';

/** (constraints: instruction record) */
export interface Constraints {
  maxChanges: number;
  suggestions: number;
  allowed: Record<OperationFamily, boolean>;
  excludedRules: string[]; // atoms, e.g. "legend(none)"
  version: number;
}

/** A solver atom: a single adaptation choice, e.g. "legend(top)". */
export type Atom = string;

/** (…_rules: artifact formal) — declarative transformation rule. */
export interface Rule {
  target: 'view' | 'xAxis' | 'yAxis' | 'legend' | 'title' | 'mark' | 'data' | 'text';
  action: 'transpose' | 'modify' | 'reposition' | 'remove' | 'wrap' | 'reduce' | 'aggregate' | 'resize';
  options?: Record<string, string | number | boolean>;
  source?: Atom; // atom it came from (for exclusion)
}

/** Design record (source_design, working_design, candidate_designs, branched_design, …). */
export interface Design {
  id: string;
  label: string;
  device: TargetDevice;
  settings: ChartSettings;
  data: Data;
  /** Rules applied on top of the resized source, in order. */
  rules: Rule[];
  /** Atoms of the adaptation (exploration/alteration designs). */
  atoms: Atom[];
  /** Vega-Lite spec (computed from settings + rules + device). */
  spec: Record<string, unknown>;
  version: number;
  parentId?: string;
}

/** (candidate_scores: evaluation numeric) */
export interface Score {
  total: number; // 0..100, higher is better
  penalties: Record<string, number>;
}

/** Formal search program (exploration_search, alteration_search). */
export interface SearchProgram {
  kind: 'exploration' | 'alteration';
  groups: { name: string; family: OperationFamily; atoms: Atom[] }[];
  base: Atom[]; // atoms fixed in (alteration search)
  conflicts: [Atom, Atom][];
  excluded: Atom[];
  minChanges: number;
  maxChanges: number;
  /** alteration: number of edits away from base, exactly. */
  distance?: number;
  text: string;
}

/** (edit_request: instruction record) */
export interface EditRequest {
  target: 'title' | 'xAxis' | 'yAxis' | 'mark' | 'legend';
  property: string;
  value: string;
}

/** (propagation_controls: instruction record) */
export interface PropagationControls {
  artboards: Record<string, boolean>; // design id -> apply?
  mode: 'same' | 'scaled';
}

export interface Suggestion {
  design: Design;
  score: Score;
  rules: Rule[];
}
