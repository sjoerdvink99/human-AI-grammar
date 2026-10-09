// Typed representations from design.json. Names follow the identifiers without versions.

export type FieldType = 'quantitative' | 'nominal' | 'ordinal' | 'temporal';
export type Row = Record<string, string | number | Date | null>;

/** data: the dataset being visualized */
export interface Dataset {
  name: string;
  columns: { name: string; type: FieldType }[];
  rows: Row[];
}

export type ChartType = 'bar' | 'line' | 'area' | 'point';
export type Aggregate = 'none' | 'sum' | 'mean' | 'count';

export interface AnnotationSettings {
  text: string;
  x: string; // data value on the x field (category, date or number as text)
}

/** chart_settings: chart type, fields, encodings, layout and annotations chosen by the author */
export interface ChartSettings {
  chartType: ChartType;
  x: string;
  y: string;
  color: string | null;
  aggregate: Aggregate;
  title: string;
  width: number;
  height: number;
  legendOrient: LegendOrient;
  annotations: AnnotationSettings[];
}

export interface Encoding {
  field: string;
  type: FieldType;
  title: string;
}

export interface AxisSpec {
  visible: boolean;
  titleVisible: boolean;
  labelAngle: number;
  labelLimit: number; // px, 0 = no limit
  labelFontSize: number;
  tickCount: number | null;
  grid: boolean;
}

export type LegendOrient = 'right' | 'top' | 'bottom' | 'left';

export interface Annotation {
  id: string;
  text: string;
  x: string; // anchor value on the x field
  y: number; // anchor value on the measure
  dx: number; // text offset from anchor, px
  dy: number;
  connector: boolean;
  visible: boolean;
  fontSize: number;
}

/** A visualization specification (source_design, working_design, candidate designs, …). */
export interface Design {
  chartType: ChartType;
  x: Encoding;
  y: Encoding;
  color: Encoding | null;
  aggregate: Aggregate;
  transposed: boolean;
  width: number;
  height: number;
  mark: { size: number | null; strokeWidth: number; points: boolean; opacity: number };
  axisX: AxisSpec;
  axisY: AxisSpec;
  legend: { visible: boolean; orient: LegendOrient };
  title: { text: string; visible: boolean; fontSize: number; anchor: 'start' | 'middle' };
  subtitle: string;
  annotations: Annotation[];
  directLabels: boolean;
  tooltip: boolean;
  dataFilter: { topN: number | null };
}

/** target_device: the screen type and size of a responsive artboard */
export interface Device {
  name: string;
  kind: 'desktop' | 'tablet' | 'phone' | 'watch' | 'custom';
  width: number;
  height: number;
}

/** A transformation rule in the responsive transformation grammar (tool_4). */
export type RuleAction = 'modify' | 'add' | 'remove' | 'transpose' | 'reposition' | 'filter';
export interface Rule {
  specifier: string; // e.g. "legend", "axis.x", "annotation#a1", "annotation.*", "mark", "data"
  action: RuleAction;
  option?: Record<string, unknown>;
  /** ASP atom this rule was derived from, if any */
  atom?: string;
}

/** An excluded transformation recorded by hiding a suggestion (process 8). */
export interface ExcludedEntry {
  id: string;
  atoms: string[]; // atom names
  kind: 'single' | 'combination';
  label: string; // human-readable description of the hidden suggestion
  rules: Rule[]; // excluded_rules
  at: number;
}

/** constraints: user constraints restricting which transformations may be used */
export interface Constraints {
  allowTranspose: boolean;
  allowDataReduction: boolean;
  allowRemoveAnnotations: boolean;
  allowRemoveLegend: boolean;
  allowChartTypeChange: boolean;
  maxTransformations: number;
  excluded: ExcludedEntry[];
}

/** candidate_scores / alteration_scores */
export interface Score {
  preservation: number; // 0..1 insight preservation (higher better)
  density: number; // 0..1 graphical density (lower better)
  total: number; // combined, higher better
  notes: string[];
}

/** One recommended design (exploration_designs, alteration_designs items). */
export interface Suggestion {
  id: string;
  kind: 'exploration' | 'alteration';
  atoms: string[];
  rules: Rule[];
  design: Design;
  score: Score;
  parentId?: string; // alteration: the exploration_focus id
}

export interface Artboard {
  id: string;
  name: string;
  kind: 'source' | 'responsive' | 'branch';
  device: Device;
  design: Design;
  /** earlier versions of this artboard's working_design (kept for revert) */
  versions: { design: Design; reason: string; at: number }[];
  locked: boolean;
}

/** edit_request: the author's manual change */
export interface EditRequest {
  target: string; // specifier-like target, e.g. "legend", "annotation#a1", "axis.x"
  property: string;
  value: unknown;
}

/** A trace of the formal artifacts (programs, answer sets, rules) for the "under the hood" drawer. */
export interface Trace {
  kind: 'exploration' | 'alteration';
  program: string;
  answerSets: string[][];
  rules: Rule[][];
  solveTime: number;
  at: number;
}
