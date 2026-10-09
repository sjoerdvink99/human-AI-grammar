// Typed representations of the design. Names follow the design identifiers (rN without version).

export type Cell = number | string;
export type Row = Record<string, Cell>;

/** Any tabular artifact: r3, r5 items, r7, r12, r18. */
export interface Table {
  columns: string[];
  rows: Row[];
}

export interface NumericColumnSpec {
  name: string;
  type: 'numeric';
  min: number;
  max: number;
}
export interface CategoricalColumnSpec {
  name: string;
  type: 'categorical';
  categories: string[];
}
export type ColumnSpec = NumericColumnSpec | CategoricalColumnSpec;

/** r1 — instruction record: the dataset specification shared by every process. */
export interface DatasetSpec {
  name: string;
  rowCount: number;
  seed: number;
  columns: ColumnSpec[];
  plot: { x: string; y: string; color: string | null };
}

export type Shape = 'normal' | 'uniform' | 'skewed' | 'bimodal';
export type Pattern = 'cluster' | 'trend-up' | 'trend-down' | 'uniform' | 'empty';

export interface Bounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export type ConstraintSource = 'user' | 'region' | 'edit';

interface ConstraintBase {
  id: string;
  source: ConstraintSource;
}
export interface DistributionConstraint extends ConstraintBase {
  kind: 'distribution';
  column: string;
  shape: Shape;
  mean: number;
  sd: number;
}
export interface CorrelationConstraint extends ConstraintBase {
  kind: 'correlation';
  a: string;
  b: string;
  r: number;
}
export interface CategoryWeightsConstraint extends ConstraintBase {
  kind: 'categorical';
  column: string;
  weights: Record<string, number>;
}
export interface RegionConstraint extends ConstraintBase {
  kind: 'region';
  x: string;
  y: string;
  bounds: Bounds;
  pattern: Pattern;
  /** Share of all rows moved into / arranged in the region (ignored for "empty"). */
  fraction: number;
  seed: number;
}
export interface PinConstraint extends ConstraintBase {
  kind: 'pin';
  row: number;
  column: string;
  value: Cell;
}

/** r2* — instruction records: one constraint each. */
export type Constraint =
  | DistributionConstraint
  | CorrelationConstraint
  | CategoryWeightsConstraint
  | RegionConstraint
  | PinConstraint;

/** r5* item — a candidate dataset with a human-readable summary of how it was drawn. */
export interface Variant {
  id: string;
  table: Table;
  summary: string[];
}

/** r9 — spatial selection on the scatter plot, in data coordinates. */
export interface RegionSelection {
  x: string;
  y: string;
  bounds: Bounds;
}

/** r10* item — a candidate pattern for the selected region, with its preview table. */
export interface PatternCandidate {
  pattern: Pattern;
  fraction: number;
  preview: Table;
}

/** r13 — evaluation numbers. */
export interface ColumnMetric {
  column: string;
  type: 'numeric' | 'categorical';
  /** KS statistic (numeric) or total variation distance (categorical), 0 = identical. */
  distance: number;
  /** 1 - distance */
  score: number;
  synthMean?: number;
  refMean?: number;
  synthSd?: number;
  refSd?: number;
}
export interface Metrics {
  columns: ColumnMetric[];
  numericColumns: string[];
  synthCorr: number[][];
  refCorr: number[][];
  /** mean absolute difference of the off-diagonal correlation entries */
  corrDiff: number;
  overall: number;
  synthRows: number;
  refRows: number;
}

/** r17 — export configuration. */
export interface ExportConfig {
  format: 'csv' | 'json';
  columns: string[];
  rowLimit: number | null;
  decimals: number;
  includeIndex: boolean;
}
