// Types shared by server and client. Names trace to the design identifiers (r1…r30).

export type Cell = string | number | null;

/** r9 / r22 — tabular dataset, loaded into SQLite as table `data`. */
export interface Dataset {
  name: string;
  columns: string[];
  rows: Cell[][];
}

/** r12 / r23 — tabular query result. */
export interface TableResult {
  columns: string[];
  rows: Cell[][];
}

/** r3 — structured analysis specification (instruction record). */
export interface Spec {
  objective: string;
  dataset_columns: string[];
  referenced_columns: string[];
  operations: string[];
  expected_output: string;
  open_questions: string[];
}

/** r4 — evaluation categorical. */
export type SpecVerdictValue = 'ready' | 'incomplete' | 'inconsistent';
export interface SpecVerdict {
  value: SpecVerdictValue;
  reasons: string[];
}

/** A node of the analysis workflow graph (r5, r8). */
export interface StepNode {
  id: string;
  title: string;
}
export interface Edge {
  from: string;
  to: string;
}

/** r28 entry — one snapshot of the workflow graph. */
export interface VersionRecord {
  id: string;
  parent: string | null;
  label: string;
  createdAt: string;
  nodes: StepNode[];
  edges: Edge[];
}

/** r5 / r8 — artifact graph. History is embedded so versions can be extracted from the graph alone (P12). */
export interface WorkflowGraph {
  nodes: StepNode[];
  edges: Edge[];
  columns: string[]; // dataset columns the workflow is about (from r3)
  version: string;
  history: VersionRecord[];
}

/** Output of model decompose (P1): r5 + r6*. */
export interface DecomposeOutput {
  steps: { id: string; title: string; instruction: string; depends_on: string[] }[];
}

/** r18 — candidate step (artifact record). */
export interface CandidateStep {
  title: string;
  instruction: string;
  depends_on: string[];
  rationale: string;
}

/** r10 + r11 — user-composed pipeline: each node is a named SQL view. */
export interface PipelineNode {
  id: string; // also the SQL view name
  sql: string;
}
export interface PipelineGraph {
  nodes: { id: string }[];
  edges: Edge[];
}

/** r21 — a literal parameter extracted from SQL. */
export interface Param {
  name: string;
  kind: 'number' | 'string';
  value: string;
  start: number;
  end: number;
}

/** r24 — chart selection (categorical). */
export type ChartType = 'bar' | 'line' | 'scatter' | 'table';
