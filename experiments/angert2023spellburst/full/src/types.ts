/** Representation types named after design identifiers (without version suffixes). */

/** semantic_map: a mapping from a key phrase of the prompt to a global variable in the code. */
export interface SemanticMapping {
  phrase: string;
  variable: string;
  min: number;
  max: number;
  value: number;
  description: string;
}

/** Kinds of operator nodes (edges with content) in the history graph. */
export type OperatorKind =
  | 'modify' // process 2
  | 'semantic' // process 4
  | 'duplicate' // process 8 (branch_operation = duplicate)
  | 'branch' // process 8 (branch_operation = branch)
  | 'merge' // process 10
  | 'extract' // process 11
  | 'compare-modify'; // process 13

/** A sketch node: source code + its rendering (rendered live from `code`). */
export interface SketchNode {
  id: string;
  title: string;
  code: string;
  x: number;
  y: number;
  createdAt: number;
  semanticMap?: SemanticMapping[];
  /** status of the most recent generation feeding this node */
  status: 'ready' | 'generating' | 'failed';
  error?: string;
}

/** An operator node: the transformation that produced `resultId` from `sourceIds`. */
export interface OperatorNode {
  id: string;
  kind: OperatorKind;
  sourceIds: string[];
  resultId: string;
  /** modification_prompt / extraction_prompt / comparison_modification_prompt / merge_prompt */
  prompt?: string;
  x: number;
  y: number;
}

/** history: the exploration graph. */
export interface History {
  sketches: Record<string, SketchNode>;
  operators: Record<string, OperatorNode>;
}

/** comparison_summary */
export interface ComparisonSummary {
  semantic: string;
  visual: string;
  code: string;
}
