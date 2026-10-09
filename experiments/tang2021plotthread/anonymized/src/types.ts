// Typed application state. Names trace back to design.json identifiers (r1 … r16).

export type FieldType = "number" | "date" | "string";
export interface Field {
  name: string;
  type: FieldType;
}
export type Row = Record<string, number | string | null>;

/** r1 — artifact record: the dataset. Dates are stored as epoch milliseconds. */
export interface Dataset {
  name: string;
  fields: Field[];
  rows: Row[];
}

export type Mark = "line" | "bar" | "point" | "area";
export type Aggregate = "none" | "sum" | "mean" | "count";
export const MARKS: Mark[] = ["line", "bar", "point", "area"];
export const AGGREGATES: Aggregate[] = ["none", "sum", "mean", "count"];

export type Filter =
  | { field: string; min: number; max: number }
  | { field: string; in: string[] };

/** Declarative chart specification; executed by a tool into a visual artifact. */
export interface ChartSpec {
  id: string;
  title: string;
  mark: Mark;
  x: string;
  y: string | null; // null → count of rows
  color: string | null;
  aggregate: Aggregate;
  filters?: Filter[];
  /** restrict colour series to these keys (used for matched groups) */
  onlySeries?: string[];
  note?: string;
}

export interface Point {
  x: number | string;
  y: number;
}
export interface Series {
  key: string;
  points: Point[];
}
/** Data computed by the execute tool for one spec. */
export interface ChartData {
  xType: "quantitative" | "temporal" | "nominal";
  series: Series[];
}

/** Direct-manipulation offsets per chart element (title, plot, legend). */
export interface ElementOverride {
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}
export type ChartElementId = "title" | "plot" | "legend";
export type Overrides = Partial<Record<ChartElementId, ElementOverride>>;

/** Any `artifact visual` (r2, r5, r10, r11 items, r12, r15, r16). */
export interface Visual {
  id: string;
  version: number;
  spec: ChartSpec;
  data: ChartData;
  overrides: Overrides;
  /** optional overlay polyline in data coordinates (the sketched pattern) */
  overlay?: { x: number; y: number }[];
}

/** r3 / r13 — instruction spatial: pixel-space strokes. */
export interface PixelPoint {
  px: number;
  py: number;
}
export type PatternSketch = PixelPoint[]; // r3
export interface Brush {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
} // r13

/** r4 — instruction record */
export interface PatternQuery {
  x: string;
  y: string;
  group: string | null;
  xMin: number;
  xMax: number;
  shape: number[]; // z-normalised, resampled sketch values
  topK: number;
}

export interface PatternMatch {
  key: string;
  distance: number;
}

/** r6 — selection spatial */
export interface ElementSelection {
  element: ChartElementId;
  bbox: { x: number; y: number; w: number; h: number };
}

/** r7 — instruction spatial */
export type DragInstruction = ElementOverride;

/** r8 — instruction categorical */
export const INTENTS = ["trend", "compare", "distribution", "correlation", "composition", "outliers"] as const;
export type Intent = (typeof INTENTS)[number];

/** r9 — instruction record produced by the model */
export interface Recommendation {
  main: ChartSpec | null;
  alternatives: ChartSpec[];
  rationale: string;
}

/** r14 — instruction record */
export interface FilterQuery {
  filters: Filter[];
}
