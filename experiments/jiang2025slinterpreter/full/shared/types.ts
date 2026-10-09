// Types shared by server and web. Names follow the design's representation identifiers.

export type NodeType =
  | 'Gene'
  | 'Pathway'
  | 'BiologicalProcess'
  | 'CellularComponent'
  | 'MolecularFunction'
  | 'Drug';

export interface KGNode {
  id: string;
  name: string;
  type: NodeType;
}

export interface KGEdge {
  id: string; // stable id, e.g. "participates_in|BRCA1|P:HR"
  source: string;
  target: string;
  relation: string;
}

/** protein_kg and knowledge_graph_n */
export interface KG {
  nodes: KGNode[];
  edges: KGEdge[];
}

export interface SLPair {
  a: string;
  b: string;
  disease: string;
}

/** sl_graph: known synthetic lethal gene pairs */
export interface SLGraph {
  genes: string[];
  diseases: string[];
  geneDiseases: Record<string, string[]>;
  pairs: SLPair[];
}

/** One row of predictions_n */
export interface PredictionRow {
  a: string;
  b: string;
  score: number;
  rank: number; // rank of b among a's partners (1 = best)
  diseases: string[];
  status: 'train' | 'test' | 'novel'; // train = known (in KG), test = held-out known pair, novel = not known
  nPaths: number;
}

/** One element of interpretive_paths_n* */
export interface InterpretivePath {
  a: string;
  b: string;
  nodes: string[]; // node ids, a ... b
  relations: string[]; // relation per hop
  edgeIds: string[];
  directions: (1 | -1)[]; // 1 = edge traversed source→target
  metapath: string; // e.g. "Gene -participates_in- Pathway -participates_in- Gene"
  score: number;
}

/** performance_n: metric rows */
export interface MetricRow {
  metric: string;
  value: number;
}

/** metapath_strategy: a rule specifying which path patterns to remove */
export interface MetapathStrategy {
  scope: 'path_edges' | 'metapath_via_node' | 'metapath_all' | 'relation_via_node';
  metapath: string;
  relation?: string;
  nodeId?: string;
  edgeIds?: string[];
}

export interface PipelineStep {
  key: string;
  label: string;
  actor: string;
  status: 'pending' | 'running' | 'done' | 'error';
  detail?: string;
}

export interface VersionSummary {
  id: number;
  parentId: number | null;
  createdAt: string;
  strategy: MetapathStrategy | null;
  note: string;
  removedEdges: number;
  kgEdges: number;
  performance: MetricRow[];
  relationWeights: Record<string, number>;
}

export interface MetapathStat {
  metapath: string;
  pathCount: number; // interpretive paths of the active version with this metapath
  pairCount: number; // predicted pairs explained by it
  meanScore: number;
  kgInstances: number; // number of KG edges taking part in such paths (approx.)
}

export interface MetapathSummary {
  suspect: InterpretivePath;
  metapath: MetapathStat;
  top: MetapathStat[]; // top metapaths overall, for context
  relationCounts: { relation: string; edges: number }[];
  intermediates: { id: string; name: string; type: NodeType; degree: number; pathCount: number }[];
}

export interface Bootstrap {
  ready: boolean;
  steps: PipelineStep[];
  descriptionFeatureSource?: 'model' | 'fallback' | 'cache';
  diseases: string[];
  geneDiseases: Record<string, string[]>;
  nodes: KGNode[];
  activeVersion: number | null;
  versions: VersionSummary[];
  inputs: { genes: number; slPairs: number; kgNodes: number; kgEdges: number; sequences: number; descriptions: number };
}

export interface VersionData {
  summary: VersionSummary;
  predictions: PredictionRow[];
  embedding: Record<string, [number, number]>;
}
