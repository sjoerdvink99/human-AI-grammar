// Typed representations, named after the design identifiers (without version suffix).

export type Row = Record<string, string | number>;

/** chart_spec: artifact record */
export interface ChartSpec {
  id: string;
  title: string;
  mark: 'bar' | 'line' | 'point';
  data: Row[];
  x: { field: string; type: 'nominal' | 'temporal' | 'quantitative'; title?: string };
  y: { field: string; type: 'quantitative'; title?: string };
  /** optional series field (multi-series line / coloured scatter) */
  color?: { field: string };
}

export interface Pt {
  x: number;
  y: number;
}

/** sketch: selection spatial — a freehand stroke in chart plot coordinates (pixels inside the plot area) */
export interface Sketch {
  id: string;
  chartId: string;
  points: Pt[];
  color: string;
}

/** sketch_type: label categorical */
export type SketchType = 'point' | 'region' | 'line';
export const SKETCH_TYPES: SketchType[] = ['point', 'region', 'line'];

/** a single drawn mark of the chart, with its pixel position, used to hit-test sketches */
export interface MarkGeom {
  index: number; // row index in chart_spec.data
  cx: number;
  cy: number;
  /** bounding box (bars); for points/line vertices x0=x1=cx */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** data_subset: selection tabular */
export interface DataSubset {
  indices: number[];
  rows: Row[];
}

/** fact_types: selection categorical (collection) */
export type FactType =
  | 'value'
  | 'difference'
  | 'rank'
  | 'extreme'
  | 'aggregate'
  | 'range'
  | 'trend'
  | 'correlation'
  | 'outlier'
  | 'proportion';
export const FACT_TYPES: FactType[] = [
  'value',
  'difference',
  'rank',
  'extreme',
  'aggregate',
  'range',
  'trend',
  'correlation',
  'outlier',
  'proportion',
];

/** data_facts: artifact record (collection item) */
export interface DataFact {
  type: FactType;
  /** what the fact is about, e.g. "2019" or "Jan–Mar" or "Series A" */
  subject: string;
  /** the measure (y field) */
  measure: string;
  /** named numeric/text parameters of the fact */
  params: Record<string, string | number>;
}

/** comparison_options: artifact record (collection item) */
export interface ComparisonOption {
  id: string;
  kind: 'rest' | 'previous' | 'next' | 'series';
  label: string;
  /** indices of the comparison target rows */
  targetIndices: number[];
  targetLabel: string;
}

/** comparison_facts: artifact record (collection item) */
export interface ComparisonFact {
  optionId: string;
  kind: ComparisonOption['kind'];
  subjectLabel: string;
  targetLabel: string;
  measure: string;
  subjectMean: number;
  targetMean: number;
  diff: number;
  pct: number | null;
}

/** comparison_cards: artifact record (collection item) */
export interface ComparisonCard {
  id: string;
  optionId: string;
  label: string;
  text: string;
  fact: ComparisonFact;
}

/** documentation_cards: artifact record (collection item) */
export interface DocCard {
  id: string;
  chartId: string;
  title: string;
  sketchId: string;
  sketchType: SketchType;
  text: string;
  drafts: string[];
  facts: DataFact[];
  subsetIndices: number[];
  comparisons: ComparisonCard[];
  createdAt: number;
}

/** documentation_hierarchy: artifact graph — a tree of groups whose leaves are cards */
export interface HierarchyGroup {
  kind: 'group';
  id: string;
  title: string;
  children: HierarchyNode[];
}
export interface HierarchyLeaf {
  kind: 'card';
  cardId: string;
}
export type HierarchyNode = HierarchyGroup | HierarchyLeaf;
