// Representations from design.json. Names follow identifiers without their version.

export interface GraphNode {
  id: string;
  label: string; // node attribute: element symbol
}
export interface GraphEdge {
  source: string;
  target: string;
}
export interface Graph {
  id: string;
  category: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** graph_database: the collection of graphs to search */
export type GraphDatabase = Graph[];

/** Names of the dimensions of a match embedding (model_1 translate output). */
export const MATCH_FEATURES = [
  'count_C',
  'count_N',
  'count_O',
  'count_S',
  'count_Cl',
  'edges_C_C',
  'edges_C_N',
  'edges_C_O',
  'edges_other',
  'rings',
  'max_degree',
  'branch_nodes',
] as const;

/** match_embeddings: graphId -> vector over MATCH_FEATURES */
export type MatchEmbeddings = Record<string, number[]>;

/** Names of the dimensions of a node alignment embedding (model_2 translate output). */
export const ALIGNMENT_FEATURES = [
  'degree',
  'in_ring',
  'nbr_C',
  'nbr_N',
  'nbr_O',
  'nbr_S',
  'nbr_Cl',
  'two_hop_size',
] as const;

/** alignment_embeddings: graphId -> nodeId -> vector over ALIGNMENT_FEATURES */
export type AlignmentEmbeddings = Record<string, Record<string, number[]>>;

/** database_overview data (rendered by OverviewView) */
export interface DatabaseOverview {
  points: { graphId: string; x: number; y: number; category: string; size: number }[];
  sizeHistogram: { bin: number; count: number }[];
  categoryCounts: { category: string; count: number }[];
  labelCounts: { label: string; count: number }[];
}

export interface PreparedDatabase {
  hash: string;
  matchEmbeddings: MatchEmbeddings;
  alignmentEmbeddings: AlignmentEmbeddings;
  overview: DatabaseOverview;
}

export interface PrepareStatus {
  stage: 'idle' | 'model_1 translate' | 'model_2 translate' | 'tool translate' | 'ready' | 'error';
  progress: number; // 0..1 within stage
  message?: string;
}

/** An element of matching_graphs / additional_matches / new_matches */
export interface Match {
  graphId: string;
  confidence: number; // 0..1
  rationale: string;
}

/** An element of approximate_matches: tagged with the perturbed query that retrieved it */
export interface ApproxMatch extends Match {
  step: number;
  queryId: string; // id of the perturbed query graph
}

/** One row of alignment_scores */
export interface AlignmentScore {
  graphId: string;
  queryNode: string;
  targetNode: string;
  score: number;
}

/** One row of node_correspondences */
export interface Correspondence {
  graphId: string;
  queryNode: string;
  targetNode: string;
  score: number;
}

/** attribute_constraints */
export interface AttributeConstraints {
  categories: string[]; // empty = any
  requiredLabels: { label: string; min: number }[];
  minNodes?: number;
  maxNodes?: number;
}
