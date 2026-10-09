// Typed application state named after the design's identifiers.

/** `*_rendering: artifact visual` — output of `[tool_2 execute]`. */
export interface Rendering {
  image: string | null; // PNG/JPEG data URL of the canvas
  error: string | null; // runtime or load error
}

/** One semantic axis in `semantic_map: artifact record`. */
export interface SemanticDimension {
  name: string;
  description: string;
  lowLabel: string;
  highLabel: string;
  min: number;
  max: number;
  step: number;
  default: number;
}

/** `global_variables: artifact record` item. */
export interface GlobalVar {
  name: string;
  value: number;
  line: number;
  isInt: boolean;
}

/** One version of a node's code; regeneration (P14) adds versions. */
export interface NodeVersion {
  code: string;
  rendering: Rendering;
  createdAt: number;
}

export type NodeKind =
  | 'source' // P1
  | 'modify' // P2 / P14
  | 'semantic' // P4
  | 'duplicate' // P8
  | 'merge' // P10
  | 'extract' // P11
  | 'comparison-modify'; // P13

/** A node in `history: artifact graph`. */
export interface HistoryNode {
  id: string;
  kind: NodeKind;
  title: string;
  versions: NodeVersion[];
  current: number;
  /** modification_prompt / extraction_prompt / comparison_modification_prompt / merge_prompt */
  prompt?: string;
  semanticMap?: SemanticDimension[];
  position: { x: number; y: number };
  createdAt: number;
}

export type Operation = 'modify' | 'semantic' | 'duplicate' | 'branch' | 'merge' | 'extract' | 'comparison-modify';

/** An operator (edge) in `history: artifact graph`. */
export interface HistoryEdge {
  id: string;
  source: string;
  target: string;
  operation: Operation;
  label?: string;
}

export interface History {
  nodes: HistoryNode[];
  edges: HistoryEdge[];
}

/** `branch_operation: instruction categorical` */
export type BranchOperation = 'duplicate' | 'branch';
