// Shared types. Names follow the design's identifiers (without version suffix).

export type NodeType =
  | 'data_loading'
  | 'data_transformation'
  | 'computation'
  | 'vis_vega'
  | 'vis_map';

export const NODE_TYPES: NodeType[] = [
  'data_loading',
  'data_transformation',
  'computation',
  'vis_vega',
  'vis_map',
];

export const NODE_TYPE_LABEL: Record<NodeType, string> = {
  data_loading: 'Data loading',
  data_transformation: 'Data transformation',
  computation: 'Computation',
  vis_vega: 'Vega-Lite chart',
  vis_map: '3D urban map',
};

/** Language of a node's logic: Python for data/computation nodes, JSON spec for vis nodes. */
export function logicLanguage(type: NodeType): 'python' | 'json' {
  return type === 'vis_vega' || type === 'vis_map' ? 'json' : 'python';
}

/** task: the overall analytical task description for the workflow */
export interface Task {
  text: string;
  /** who produced the current text */
  origin: 'user' | 'model' | 'inferred' | 'none';
  version: number;
}

/** task_schema: a structured breakdown of the task into required fields */
export interface TaskSchema {
  objective: string;
  study_area: string;
  spatial_unit: string;
  time_range: string;
  datasets: string[];
  analyses: string[];
  visualizations: string[];
}

export const TASK_SCHEMA_REQUIRED: (keyof TaskSchema)[] = [
  'objective',
  'study_area',
  'datasets',
  'analyses',
  'visualizations',
];

/** schema_check: whether the structured task is complete and valid */
export interface SchemaCheck {
  status: 'valid' | 'incomplete';
  missing: string[];
  problems: string[];
}

/** subtask lives on each node (subtasks = the collection over all nodes) */
export interface FlowNode {
  id: string;
  type: NodeType;
  label: string;
  subtask: string;
  /** node_logic: Python code or a declarative JSON spec */
  logic: string;
  position: { x: number; y: number };
}

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
}

/** dataflow: the editable graph of connected workflow nodes */
export interface Dataflow {
  nodes: FlowNode[];
  edges: FlowEdge[];
}

/** candidate_flow: a proposed graph of connected analysis and visualization nodes */
export interface CandidateFlow {
  nodes: { key: string; type: NodeType; label: string; subtask: string }[];
  edges: { from: string; to: string }[];
}

/** candidate_nodes: suggested next nodes */
export interface CandidateNode {
  type: NodeType;
  label: string;
  subtask: string;
  connect_from: string[];
  rationale: string;
}

/** processed_data / input_data / output_data */
export interface TableData {
  columns: string[];
  dtypes: Record<string, string>;
  rows: Record<string, unknown>[];
  total_rows: number;
}

export interface ExecutionResult {
  ok: boolean;
  /** tabular output (python nodes, or the data bound to a vis node) */
  output?: TableData;
  /** for vis nodes: the spec with data bound, ready to render */
  rendered_spec?: unknown;
  stdout?: string;
  error?: string;
  duration_ms: number;
}

/** parameter: an adjustable value annotated in a node's code */
export interface Param {
  name: string;
  line: number;
  kind: 'number' | 'string' | 'boolean';
  value: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  label?: string;
}

/** inspection_focus */
export interface InspectionFocus {
  column: string;
  view: 'distribution' | 'map' | 'timeline';
}

/** snapshot: a saved version of the workflow with the action that triggered it */
export interface Snapshot {
  id: string;
  parentId: string | null;
  action: string;
  time: string;
  task: Task;
  dataflow: Dataflow;
}

/** history: a tree of saved workflow versions */
export interface History {
  snapshots: Snapshot[];
  currentId: string | null;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  kind?: 'task' | 'clarify' | 'schema' | 'flow' | 'error' | 'info';
}

export interface Dataset {
  name: string;
  source: 'sample' | 'upload';
  columns: string[];
  rows: number;
}
