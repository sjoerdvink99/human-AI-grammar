// Types named after the design's identifiers (without version suffix).

export type NodeType = "gene" | "pathway" | "process" | "disease" | "drug";

export interface KGNode {
  id: string;
  type: NodeType;
  label: string;
}

export interface KGEdge {
  source: string;
  target: string;
  relation: string; // e.g. "SL", "in_pathway", "participates_in", "associated_with", "targets", "interacts"
  weight: number; // 1 by default; strategies may change it
}

/** knowledge_graph (artifact graph) */
export interface KnowledgeGraph {
  version: number;
  nodes: KGNode[];
  edges: KGEdge[];
  excludedMetapaths: string[]; // metapaths masked out of the predictor by a strategy
}

/** gene_features (artifact numeric)* — one vector per gene */
export interface GeneFeature {
  gene: string;
  sequence: number[];
  description: number[];
  vector: number[];
}

/** trained_model (artifact numeric) */
export interface TrainedModel {
  version: number;
  metapaths: string[];
  weights: number[]; // one per metapath, then one for feature similarity
  bias: number;
  excludedMetapaths: string[];
}

/** predictions (artifact tabular) row */
export interface Prediction {
  geneA: string;
  geneB: string;
  score: number;
  rank: number;
  known: boolean; // pair is a known SL edge in the training split
  heldOut: boolean; // pair is a held-out positive (test)
  diseases: string[];
}

/** interpretive_paths (artifact graph)* — one path between a predicted pair */
export interface InterpretivePath {
  id: string;
  pair: [string, string];
  nodes: string[];
  relations: string[];
  metapath: string; // e.g. "gene-in_pathway-pathway-in_pathway-gene"
  importance: number;
}

/** performance (evaluation tabular) row */
export interface PerformanceRow {
  metric: string;
  value: number;
}

/** metapath_strategy (instruction record) */
export interface MetapathStrategy {
  metapath: string;
  action: "exclude_metapath" | "downweight_relation" | "upweight_relation" | "remove_path_edges";
  relation?: string;
  factor?: number;
  pathId?: string;
}

export interface ModelVersion {
  version: number;
  kgVersion: number;
  trainedModel: TrainedModel;
  predictions: Prediction[];
  interpretivePaths: InterpretivePath[];
  performance: PerformanceRow[];
  strategy?: MetapathStrategy;
  operationNote?: string;
  parentVersion?: number;
  kgStats: { nodes: number; edges: number };
}

export interface PipelineStep {
  key: string;
  label: string; // "[tool_1 compose]" etc.
  status: "pending" | "running" | "done" | "error";
  detail?: string;
}

export interface Round {
  id: number;
  from: number; // model version before
  to: number; // model version after
  strategy: MetapathStrategy;
  operationNote: string;
  decision?: "adopted" | "reverted";
}

export interface AppStateSummary {
  pipeline: PipelineStep[];
  ready: boolean;
  currentVersion: number | null;
  latestModifiedVersion: number | null;
  versions: { version: number; kgVersion: number; performance: PerformanceRow[]; strategy?: MetapathStrategy; operationNote?: string }[];
  rounds: Round[];
  modelProvider: string;
  descriptionDimensions: string[];
}
