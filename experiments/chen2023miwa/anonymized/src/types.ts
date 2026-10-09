// Typed application state. Each type is named after the design identifier it implements.

/** r1 (artifact visual) — the source chart, an SVG document. Also r11 / r10 are visuals. */
export type SvgDoc = string;

/** r2 (artifact tabular) — the dataset behind the chart. */
export interface Dataset {
  columns: string[];
  rows: Record<string, string>[];
}

export type Channel = 'x' | 'y' | 'color' | 'size';
export const CHANNELS: Channel[] = ['x', 'y', 'color', 'size'];

/** r3* (instruction record, collection) — one hint per mapped channel. */
export interface EncodingHint {
  channel: Channel;
  field: string;
}

export type FieldType = 'quantitative' | 'temporal' | 'nominal' | 'none';
export type ScaleType = 'linear' | 'sqrt' | 'log' | 'time' | 'band' | 'point' | 'ordinal' | 'constant';
export const SCALE_TYPES: ScaleType[] = ['linear', 'sqrt', 'log', 'time', 'band', 'point', 'ordinal', 'constant'];

export type MarkType = 'bar' | 'point' | 'line';

/** One row of r4 (artifact tabular) — the encoding table. */
export interface EncodingRow {
  channel: Channel;
  field: string; // '' when the channel is constant
  type: FieldType;
  scale: ScaleType;
  domain: (string | number)[];
  range: (string | number)[];
  /** band scales: bandwidth in px; otherwise null */
  bandwidth: number | null;
  /** goodness of fit (R²) of the extracted mapping, null when not applicable */
  fit: number | null;
}

/** r4 (artifact tabular) — encoding table plus the chart-level facts it applies to. */
export interface EncodingTable {
  mark: MarkType;
  orientation: 'vertical' | 'horizontal';
  width: number;
  height: number;
  rows: EncodingRow[];
}

/** One row of r5 / r5_2 (artifact tabular) — the mark table. */
export interface MarkRow {
  id: number;
  tag: 'rect' | 'circle' | 'vertex';
  x: number;
  y: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
  r: number;
  fill: string;
  /** the dataset row bound to this mark (empty for r5_2) */
  datum: Record<string, string>;
}

/** r6 (artifact formal) — generated chart program, split into named stages. */
export interface ChartCode {
  stages: { name: StageName; code: string }[];
}
export type StageName = 'setup' | 'data' | 'scales' | 'axes' | 'marks';
export const STAGES: StageName[] = ['setup', 'data', 'scales', 'axes', 'marks'];

/** What a sentence of the explanation refers to (used by tool_1 match). */
export type SentenceTarget =
  | { kind: 'canvas' }
  | { kind: 'marks' }
  | { kind: 'channel'; channel: Channel }
  | { kind: 'value'; field: string; value: string }
  | { kind: 'axis'; axis: 'x' | 'y' };

export interface Sentence {
  id: string;
  stage: StageName;
  text: string;
  target: SentenceTarget;
}

/** r7 (artifact language) — explanation of r6, sentence by sentence. */
export interface Explanation {
  sentences: Sentence[];
}

/** r9 (selection spatial) — a region in r1's coordinate system. */
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
  label?: string;
}

/** r12 (instruction categorical) — stage to run up to. */
export type StageChoice = StageName;

/** r13 (artifact record) — execution snapshot. */
export interface ExecutionRecord {
  stage: StageName;
  ok: boolean;
  error?: string;
  fields: { name: string; kind: string; value: string }[];
}

/** r14 (instruction categorical) — which data to execute r6 with. */
export type DataSourceChoice = 'dataset' | 'recovered';

/** r15 (evaluation language) — fidelity verdict. */
export interface FidelityReport {
  verdict: 'match' | 'partial' | 'mismatch';
  summary: string;
  details: string[];
}
