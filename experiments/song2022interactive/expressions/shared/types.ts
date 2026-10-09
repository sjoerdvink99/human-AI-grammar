// Representations from design.json. Names follow the identifiers without version suffix.

export interface GraphNode {
  id: number;
  label: string; // semantic region label, or '*' for a relaxed (wildcard) query node
  area: number; // fraction of the image covered by the region, 0..1
}

export type Edge = [number, number];

/** One item of (graph_database_1: artifact graph)* */
export interface Graph {
  id: string;
  scene: string;
  nodes: GraphNode[];
  edges: Edge[];
}

/** (query_graph_1: instruction graph) and (perturbed_query_n: instruction graph) */
export interface QueryGraph {
  sourceGraphId: string;
  nodes: GraphNode[];
  edges: Edge[];
  /** for perturbed queries: what was changed, in order */
  perturbations?: string[];
}

export const MATCH_EMBEDDING_AXES = [
  'natural',
  'urban',
  'water',
  'animals',
  'vegetation',
  'people',
  'vehicles',
  'open_sky',
  'structural_complexity',
  'connectivity',
] as const;

export const ALIGNMENT_EMBEDDING_AXES = [
  'background',
  'foreground_object',
  'natural',
  'man_made',
  'animate',
  'vertical_position_top',
  'centrality',
  'relative_size',
] as const;

/** One item of (match_embeddings_1: artifact numeric)* */
export interface MatchEmbedding {
  graphId: string;
  vector: number[]; // aligned with MATCH_EMBEDDING_AXES, values 0..1
}

/** One item of (alignment_embeddings_1: artifact numeric)* */
export interface AlignmentEmbedding {
  graphId: string;
  nodeId: number;
  vector: number[]; // aligned with ALIGNMENT_EMBEDDING_AXES, values 0..1
}

/** One point of (database_overview_1: artifact visual) */
export interface OverviewPoint {
  graphId: string;
  scene: string;
  x: number;
  y: number;
}

/** One item of (matching_graphs_1 | additional_matches_1 | approximate_matches_1 ...: artifact graph)* */
export interface Match {
  graphId: string;
  confidence: number; // model_1 confidence 0..1
  /** for approximate matches: round in which it was found (0 = exact search) */
  round?: number;
}

/** Row of (alignment_scores_1: artifact tabular) */
export interface AlignmentScore {
  graphId: string;
  queryNode: number;
  targetNode: number;
  score: number;
}

/** Row of (node_correspondences_1: artifact tabular) */
export type Correspondence = AlignmentScore;

/** (approximate_mode_1: instruction categorical) */
export const APPROXIMATE_MODES = ['drop_edge', 'drop_node', 'relax_label'] as const;
export type ApproximateMode = (typeof APPROXIMATE_MODES)[number];

/** (attribute_constraints_1: instruction record) */
export interface AttributeConstraints {
  scenes: string[]; // empty = any
  minNodes: number | null;
  maxNodes: number | null;
  requiredLabels: string[]; // graph must contain all of these labels
  minMatchedArea: number | null; // total area of corresponded nodes must be ≥ this
  minConfidence: number | null;
}

export interface SearchResult {
  query: QueryGraph;
  matches: Match[];
  alignmentScores: AlignmentScore[];
  correspondences: Correspondence[];
}

export interface ApproximateResult {
  perturbedQueries: QueryGraph[]; // perturbed_query_1, _2, … all versions kept
  finalQuery: QueryGraph;
  matches: Match[]; // approximate_matches_1
  alignmentScores: AlignmentScore[];
  correspondences: Correspondence[];
  rounds: { query: QueryGraph; newMatches: Match[] }[];
}
