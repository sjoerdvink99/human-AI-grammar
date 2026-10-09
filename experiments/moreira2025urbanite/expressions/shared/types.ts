// Typed representations of the System X design. Names follow design identifiers
// without their version suffix.

export type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;

/** uploaded_data, input_data, output_data, processed_data (artifact tabular) */
export interface Table {
  name: string;
  columns: string[];
  rows: Row[];
}

/** task_schema (instruction record) */
export interface TaskSchema {
  inputs: { dataset: string; columns: string[] }[];
  output: { description: string; columns: string[] };
  operations: string[];
  constraints: string[];
}

/** schema_check (evaluation categorical) */
export type SchemaVerdict = 'pass' | 'warn' | 'fail';
export interface SchemaCheck {
  verdict: SchemaVerdict;
  issues: string[];
}

/** A node of dataflow / candidate_flow / manual_dataflow (artifact graph). */
export interface FlowNode {
  id: string;
  kind: 'source' | 'transform';
  title: string;
  /** subtask (instruction language): the node's natural-language description */
  subtask: string;
  /** node_logic (artifact formal): JavaScript source; empty for sources */
  code: string;
  /** dataset name for source nodes */
  dataset?: string;
  position?: { x: number; y: number };
}

export interface FlowEdge {
  source: string;
  target: string;
}

/** dataflow (artifact graph) */
export interface Dataflow {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

/** candidate_nodes (artifact record)* */
export interface CandidateNode {
  title: string;
  subtask: string;
  code: string;
  parentIds: string[];
  rationale: string;
}

/** parameter (instruction record) */
export type Params = Record<string, unknown>;

/** snapshot (artifact record) */
export interface Snapshot {
  id: string;
  parentId: string | null;
  label: string;
  time: number;
  dataflow: Dataflow;
}

/** history (artifact graph): snapshots linked by parentId */
export interface History {
  snapshots: Snapshot[];
  headId: string | null;
}

/** inspection_focus (selection categorical) */
export type InspectionFocus = 'table' | 'stats' | 'chart';

/** Dataset summary sent to models instead of full tables. */
export interface DatasetInfo {
  name: string;
  columns: string[];
  sample: Row[];
  rowCount: number;
}
