// Typed application state, named after the design's representation ids (r1 … r35).

export type Row = Record<string, string | number | Date | null>;

/** r1 — artifact tabular: the dataset. */
export interface Table {
  name: string;
  columns: string[];
  rows: Row[];
}

export type FieldType = 'quantitative' | 'temporal' | 'ordinal' | 'nominal';

/** r2 — instruction record: how to profile the table. */
export interface ProfileOptions {
  includedColumns: string[];
  rowLimit: number;
  typeOverrides: Record<string, FieldType | 'auto'>;
}

export interface FieldProfile {
  name: string;
  type: FieldType;
  cardinality: number;
  missing: number;
  min?: number | string;
  max?: number | string;
  mean?: number;
  topValues: { value: string; count: number }[];
}

/** r3 — artifact record: the data schema / profile. */
export interface DataSchema {
  tableName: string;
  rowCount: number;
  fields: FieldProfile[];
  rows: Row[]; // typed, limited rows used by downstream execution
}

export const MARKS = ['point', 'bar', 'line', 'area', 'tick', 'rect'] as const;
export type Mark = (typeof MARKS)[number];
export const CHANNELS = ['x', 'y', 'color', 'size', 'shape', 'row', 'column'] as const;
export type Channel = (typeof CHANNELS)[number];
export const AGGREGATES = ['none', 'mean', 'sum', 'median', 'count'] as const;
export type Aggregate = (typeof AGGREGATES)[number];

/** Hard constraints a human can toggle in r5. */
export const HARD_CONSTRAINTS = {
  no_duplicate_channel: 'Each channel is used at most once',
  needs_position: 'Every chart uses x or y',
  aggregate_only_quantitative: 'mean/sum/median only on quantitative fields',
  bin_only_quantitative: 'Binning only on quantitative fields',
  no_bin_and_aggregate: 'A field is not binned and aggregated at once',
  aggregate_consistency: 'If anything is aggregated, every other continuous field is aggregated or binned',
  count_needs_group: 'A count needs a discrete or binned field to group by',
  line_area_need_xy: 'Line and area marks use both x and y',
  bar_needs_discrete_and_continuous: 'Bars use x and y: one discrete or temporal, one continuous',
  rect_needs_discrete_xy: 'Rect (heatmap) uses discrete x and y',
  shape_low_cardinality: 'Shape only for nominal/ordinal fields with at most 6 values',
  size_not_nominal: 'Size is not used for nominal fields',
  facet_discrete: 'Row/column facets use discrete fields with at most 12 values',
  facet_needs_position: 'Facets only when x or y is used',
} as const;
export type HardConstraint = keyof typeof HARD_CONSTRAINTS;

/** r5 — instruction record: the chart request, also the hard constraints used by match. */
export interface ChartRequest {
  fields: string[];
  marks: Mark[];
  channels: Channel[];
  maxExtraFields: number;
  hard: Record<HardConstraint, boolean>;
  topK: number;
}

/** Soft constraints whose weights live in r6. */
export const SOFT_CONSTRAINTS = {
  aggregate: 'An encoding is aggregated',
  bin: 'An encoding is binned',
  count: 'A count of records is shown',
  color_used: 'Color channel is used',
  size_used: 'Size channel is used',
  shape_used: 'Shape channel is used',
  facet_used: 'Row/column facet is used',
  continuous_on_color: 'A continuous field is on color',
  high_cardinality_color: 'More than 10 categories on color',
  discrete_on_y: 'A discrete field is on y (horizontal layout)',
  temporal_not_on_x: 'A temporal field is not on x',
  line_without_order: 'Line/area x is not temporal, ordinal or binned',
  mark_tick: 'Tick mark',
  mark_rect: 'Rect mark',
  mark_area: 'Area mark',
  point_on_aggregate: 'Point mark with aggregated data',
  bar_unaggregated: 'Bar/line/area over groups shows raw, unaggregated values',
  extra_field: 'A field beyond the requested fields is added',
  overplotting: 'Execution: more than 400 marks share a point view',
  too_many_categories: 'Execution: more than 20 categories on a discrete axis',
  anchor_edit: 'Each edit away from the anchor chart (related charts)',
} as const;
export type SoftConstraint = keyof typeof SOFT_CONSTRAINTS;
/** Soft constraints that can only be checked after executing the spec on the data. */
export const DATA_SOFT: SoftConstraint[] = ['overplotting', 'too_many_categories'];

/** r6 — instruction record: soft constraint weights. */
export type Weights = Record<SoftConstraint, number>;

export type Wild<T> = T | '?';

export interface QueryEncoding {
  field: Wild<string>; // '*' = count of records
  channel: Wild<Channel>;
  aggregate: Wild<Aggregate>;
  bin: Wild<boolean>;
  optional?: boolean; // slot may be left empty by the solver
}

/** r7 — artifact record: the query / main chart specification (partial when wildcards remain). */
export interface Query {
  mark: Wild<Mark>;
  encodings: QueryEncoding[];
}

export interface Encoding {
  field: string; // '*' = count
  type: FieldType;
  channel: Channel;
  aggregate: Aggregate;
  bin: boolean;
}

/** r9 / r17 — artifact formal: one answer set of the solver. */
export interface Solution {
  id: string;
  mark: Mark;
  encodings: Encoding[];
  violations: Partial<Record<SoftConstraint, number>>;
  staticCost: number;
  dataWeights: Partial<Weights>; // weights of execution-time soft constraints, carried from the program
  facts: string; // the formal text of the answer set
}

/** r11 / r19 — artifact record: a Vega-Lite spec executed on the data. */
export interface ExecutedChart {
  id: string;
  solution: Solution;
  vlText: string; // r10/r18 formal text
  spec: Record<string, unknown>;
  stats: { markCount: number; discreteCardinality: Partial<Record<Channel, number>>; groups: number };
  violations: Partial<Record<SoftConstraint, number>>; // static + data
  cost?: number; // r12 / r20
}

/** r26 — artifact record: a multi-view composition. */
export interface Composition {
  layout: 'hconcat' | 'vconcat';
  views: { role: 'main' | 'related'; mark: Mark; encodings: Encoding[] }[];
}

export type EditOp =
  | 'set_mark'
  | 'add_field'
  | 'remove_field'
  | 'set_channel'
  | 'set_aggregate'
  | 'toggle_bin'
  | 'swap_xy';

/** r28 — instruction record: the requested edit. */
export interface EditRequest {
  op: EditOp;
  mark?: Mark;
  field?: string;
  channel?: Channel;
  aggregate?: Aggregate;
}

/** r29 — instruction record: where the edit is applied. */
export interface EditScope {
  target: 'main' | 'all_views';
  layout: 'hconcat' | 'vconcat';
}

/** r34 — selection record: a pairwise preference among recommendations. */
export interface PreferencePair {
  better: string;
  worse: string;
}

export interface Versioned<T> {
  version: number;
  value: T;
  note: string;
}
