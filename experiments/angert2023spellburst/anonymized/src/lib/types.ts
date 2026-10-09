// Representations from design.json. Identifiers are named after the design's ids (without version).

/** r1, r7, r14, r23, r29, r35, r45 — `artifact formal`: a Vega-Lite spec serialised as JSON text. */
export type Code = string;

/** r2, r8, r15, r24, r30, r36, r46 — `artifact visual`: a rendered chart (SVG markup). */
export type ChartSvg = string;

/** r12 — `artifact record`: one AI-designed widget. */
export interface WidgetSpec {
  name: string; // placeholder name used as "{{name}}" in the template (r14)
  label: string;
  kind: 'slider' | 'select' | 'color' | 'checkbox' | 'text';
  default: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: (string | number)[];
  description?: string;
}

/** r17 — `instruction record`: values chosen in the widget panel. */
export type WidgetValues = Record<string, string | number | boolean>;

/** r18 — `artifact record`: a literal found in the code. */
export interface Literal {
  path: (string | number)[];
  key: string; // pretty path, e.g. "encoding.x.bin.maxbins"
  value: string | number | boolean;
  type: 'number' | 'color' | 'boolean' | 'enum' | 'string';
  options?: string[];
}

/** r20 — `instruction record`: overrides for literals, keyed by pretty path. */
export type LiteralOverrides = Record<string, string | number | boolean>;

/** r22 — `instruction categorical`. */
export type CombineOp = 'hconcat' | 'vconcat' | 'layer';
export const COMBINE_OPS: CombineOp[] = ['hconcat', 'vconcat', 'layer'];

/** How a node came to exist — the process that composed it into the graph. */
export type NodeOrigin =
  | 'root' // P1
  | 'modify' // P2
  | 'widgets' // P4
  | 'combine' // P8
  | 'blend' // P10
  | 'extract' // P11
  | 'compare-followup'; // P13

export interface NodeAttempt {
  code: Code;
  svg?: ChartSvg;
  at: number;
}

/** A node of r3 (`artifact graph`). */
export interface ChartNode {
  id: string;
  label: string;
  origin: NodeOrigin;
  instruction?: string; // r5 / r28 / r33 / r43 that produced it
  combineOp?: CombineOp;
  code: Code; // effective code that gets executed
  svg?: ChartSvg;
  error?: string;
  // P4/P5 — widget nodes
  template?: Code; // r14
  widgets?: WidgetSpec[]; // r12
  widgetValues?: WidgetValues; // r17
  // P6/P7 — literal tweaks
  literalOverrides?: LiteralOverrides; // r20
  // P14 — earlier versions kept for revert
  history?: NodeAttempt[];
  createdAt: number;
}

export interface Edge {
  source: string;
  target: string;
}

/** r3 — `artifact graph`. */
export interface Graph {
  nodes: ChartNode[];
  edges: Edge[];
}

/** r40 — `artifact language`: comparison text, each point linked to the nodes it talks about. */
export interface Comparison {
  summary: string;
  points: { text: string; nodeIds: string[] }[];
  nodeIds: string[]; // nodes that were compared (r37)
}

/** Brief graph context sent to the model (from r3). */
export interface GraphContextNode {
  id: string;
  label: string;
  instruction?: string;
  parents: string[];
}
