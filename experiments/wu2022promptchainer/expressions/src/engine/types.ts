// Typed state for the design's representations. Names follow the design identifiers.

export type ModelRole = "model_1" | "model_2";

/** A value flowing along an edge. `null` means "branch not taken" (gated by a classifier). */
export type Rec = { [k: string]: unknown };
export type Value = string | Rec | Value[];
export type MaybeValue = Value | null;

export type NodeKind =
  | "input" // chain_input enters here
  | "llm" // [model generate|extract|expand]
  | "classifier" // [model assign] -> label categorical
  | "split" // [tool decompose]
  | "filter" // [tool select]
  | "join" // [tool compose]
  | "query" // [tool translate] -> youtube_query record
  | "youtube" // [tool execute] YouTube search
  | "transform" // [tool modify]
  | "humanSelect" // [human select] — pauses the run
  | "output"; // chain_output leaves here

export interface TransformRule {
  find: string;
  replace: string;
  flags: string;
}

export interface NodeData {
  [k: string]: unknown;
  label: string;
  /** node_prompt: template with {{handle}} slots (llm, classifier). */
  prompt?: string;
  /** input_handles extracted from prompt (tool_1 extract), applied to ports (tool_1 modify). */
  handles?: string[];
  role?: ModelRole;
  /** descriptive model operation shown on the node: generate / extract / expand / assign */
  op?: string;
  /** For list inputs: map over this handle (one call per item). Empty = join lists into one call. */
  mapOver?: string;
  /** llm: split the model output into a collection on this separator ("\\n" = lines) */
  listSeparator?: string;
  categories?: string[];
  splitMode?: "lines" | "separator" | "comma";
  separator?: string;
  allowed?: string[];
  fallback?: string;
  itemTemplate?: string;
  joiner?: string;
  prefix?: string;
  suffix?: string;
  queryTemplate?: string;
  maxResults?: number;
  rules?: TransformRule[];
  /** the subtask (P1) this node was composed from */
  subtaskId?: string;
}

export interface ChainNode {
  id: string;
  type: NodeKind;
  position: { x: number; y: number };
  data: NodeData;
}

export interface ChainEdge {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
}

/** chain (artifact graph). `version` increments on every tool_1 modify (chain_1 -> chain_2 ...). */
export interface Chain {
  version: number;
  nodes: ChainNode[];
  edges: ChainEdge[];
}

/** input_handles (artifact record) */
export interface InputHandles {
  nodeId: string;
  handles: string[];
}

export type StepStatus = "done" | "skipped" | "error" | "waiting" | "running";

export interface NodeStep {
  nodeId: string;
  label: string;
  kind: NodeKind;
  inputs: Record<string, MaybeValue>;
  /** intermediate_output: per output handle */
  outputs: Record<string, MaybeValue>;
  status: StepStatus;
  error?: string;
  /** model prompts actually sent (for inspection) */
  prompts?: string[];
  ms?: number;
  /** true when the human edited this output (P5) */
  edited?: boolean;
  /** true when the value was carried over from the parent run instead of recomputed */
  carried?: boolean;
}

/** execution_trace (artifact record) */
export interface Trace {
  steps: Record<string, NodeStep>;
  order: string[];
  error?: string;
}

export interface Run {
  id: string;
  at: number;
  chainVersion: number;
  chainInput: string;
  trace: Trace;
  /** chain_output: output-node label -> value */
  chainOutput: Record<string, MaybeValue>;
  /** chain_feedback (evaluation language) */
  feedback: string;
  rating: "up" | "down" | null;
  /** P5 downstream re-run: the run it was derived from and the node whose output was edited */
  parentRunId?: string;
  editedNodeId?: string;
  status: "running" | "waiting" | "done" | "error";
}

/** One round of the P3 node-testing loop. */
export interface TestRound {
  id: string;
  at: number;
  prompt: string; // node_prompt at test time
  testInput: Record<string, string>; // test_input
  filledPrompt: string; // filled_prompt
  output: string; // test_output
  error?: string;
  rating: "up" | "down" | null;
  feedback: string; // node_feedback
}

export interface Subtask {
  id: string;
  text: string;
  kind: NodeKind;
  nodeId?: string;
}
