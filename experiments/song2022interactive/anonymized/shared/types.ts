// Typed representations of the System X design. Names follow the design identifiers (r1…r25).

export const ATOM_LABELS = ['C', 'N', 'O', 'S', 'Cl'] as const;
export type AtomLabel = (typeof ATOM_LABELS)[number];

export interface GNode {
  id: string;
  label: string;
}

/** r1 item, r5, r8/r13/r16/r20/r21 items: (artifact graph) */
export interface Graph {
  id: string;
  name: string;
  family: string;
  nodes: GNode[];
  edges: [string, string][];
}

/** r7 / r19: (instruction graph) — the query pattern */
export interface QueryNode extends GNode {
  /** where the node came from, when extracted from a graph (links it to r3) */
  source?: { graphId: string; nodeId: string };
}
export interface QueryGraph {
  nodes: QueryNode[];
  edges: [string, string][];
}

/** r2 item: (artifact numeric) — one vector per graph, produced by model_1 */
export const GRAPH_EMBEDDING_DIMS = [
  'ring_content',
  'chain_length',
  'branching',
  'heteroatom_ratio',
  'size',
  'density',
  'symmetry',
  'polarity',
] as const;
export interface GraphEmbedding {
  graphId: string;
  vector: number[];
}

/** r3 item: (artifact numeric) — one vector per node, produced by model_2 */
export const NODE_EMBEDDING_DIMS = [
  'degree',
  'in_ring',
  'electronegativity',
  'centrality',
  'neighbor_heteroatoms',
  'terminal',
] as const;
export interface NodeEmbedding {
  graphId: string;
  nodeId: string;
  vector: number[];
}

/** r4 data: 2-D positions of r2 */
export interface ProjectedPoint {
  graphId: string;
  x: number;
  y: number;
}

/** r6: (selection spatial) — brush rectangle in the node-link view's coordinates */
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** r9 / r23 row: (artifact tabular) */
export interface NodeScore {
  graphId: string;
  queryNode: string;
  targetNode: string;
  score: number;
}

/** r10 / r24 row: (artifact tabular) */
export interface Alignment {
  graphId: string;
  queryNode: string;
  targetNode: string;
  score: number;
}

/** r15: (instruction record) */
export interface MatchFilter {
  minNodes: number;
  maxNodes: number;
  mustContainLabel: string; // '' = any
  nameContains: string;
}

/** r18: (instruction categorical) */
export type GrowLabel = AtomLabel;

/** One round of the P6 loop, kept so earlier rounds stay visible. */
export interface GrowRound {
  round: number;
  query: QueryGraph; // r19_n
  matchedIds: string[]; // r20 / r22
}

/** r21: composed result of the P6 loop */
export interface ComposedResult {
  graphs: Graph[];
  /** for each graph id, the last round it still matched in */
  survivedRound: Record<string, number>;
}
