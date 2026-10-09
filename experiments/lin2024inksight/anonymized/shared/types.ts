// Types named after the design's identifiers (version suffix dropped).

export type Row = Record<string, string | number>;

/** r2 — artifact record: the chart specification together with its data. */
export interface ChartSpec {
  title: string;
  xField: string;
  yField: string;
  seriesField: string | null;
  xType: 'temporal' | 'quantitative';
  rows: Row[];
}

/** r3 — selection spatial: a brush in data coordinates (x as number; ms for temporal). */
export interface Brush {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** r4 — label categorical: what kind of selection the brush is. */
export type SelectionKind = 'point' | 'span' | 'box';
export const SELECTION_KINDS: SelectionKind[] = ['point', 'span', 'box'];

/** r6 — selection categorical (one per item): kinds of fact that apply to the rows. */
export type FactType = 'value' | 'extreme' | 'trend' | 'change' | 'comparison' | 'outlier';
export const FACT_TYPES: FactType[] = ['value', 'extreme', 'trend', 'change', 'comparison', 'outlier'];

/** r10 — selection spatial (one per annotation): where on the chart an annotation points. */
export interface Anchor {
  id: string;
  x: number;
  y: number;
  series: string | null;
}

/** r7 / r13 — artifact record: a computed fact about the data. */
export interface Fact {
  id: string;
  type: FactType;
  series: string | null;
  x0: number;
  x1: number;
  values: Record<string, number | string>;
  anchor: Omit<Anchor, 'id'>;
}

/** r11 — artifact record: an annotation on the chart. */
export interface Annotation {
  id: string;
  text: string;
  factType: FactType | 'note';
  anchorId: string;
  insightId: string;
  /** Label offset from its anchor, in pixels (moved by dragging the label). */
  dx: number;
  dy: number;
  /** True once the human has dragged the label; otherwise it is auto-placed to avoid overlap. */
  moved?: boolean;
}

/** Output of process 1 for one brush: r9 + r10* + r11*. */
export interface Insight {
  id: string;
  brush: Brush;
  /** r9 — the caption as produced by the model (with ⟦fN⟧ tags). */
  rawCaption: string;
  /** r9 versions as shown to and edited by the human (r9_1, r9_2, ...). */
  captionVersions: string[];
}

/** r12 — artifact record: a related segment of the data found by expansion. */
export interface Segment {
  id: string;
  series: string | null;
  x0: number;
  x1: number;
  reason: 'same-range-other-series' | 'similar-shape' | 'largest-change' | 'global-extreme';
}

/** r16 — artifact record: a suggested annotation for a related segment. */
export interface Suggestion {
  id: string;
  text: string;
  factType: FactType;
  range: { series: string | null; x0: number; x1: number };
  anchor: Omit<Anchor, 'id'>;
}

/** r19 — artifact graph: a story made from annotations. */
export interface StoryNode {
  id: string;
  annotationId: string;
  label: string;
  x: number;
  y: number;
}
export interface StoryEdge {
  id: string;
  source: string;
  target: string;
  label: string;
}
export interface StoryGraph {
  nodes: StoryNode[];
  edges: StoryEdge[];
}
