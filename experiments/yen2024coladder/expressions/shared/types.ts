// Typed representations from design.json. Names follow the design identifiers without versions.

/** Where a prompt-tree node came from. */
export type NodeOrigin = "human" | "model-inferred" | "recommendation" | "code-edit";

/**
 * Sync status of a node relative to the code.
 * - synced: text and linked lines are consistent
 * - edited: the human changed the text since the code was last updated
 * - code-changed: the linked code lines were edited directly by the human
 * - orphaned: all linked code lines were removed
 */
export type NodeStatus = "synced" | "edited" | "code-changed" | "orphaned";

export interface LineRange {
  start: number; // 1-based inclusive
  end: number; // 1-based inclusive
}

export interface PromptNode {
  id: string;
  text: string;
  children: PromptNode[];
  lines: LineRange[];
  origin: NodeOrigin;
  status: NodeStatus;
}

/** prompt_tree: instruction graph. The root holds no text; its children are top-level steps. */
export interface PromptTree {
  root: PromptNode;
}

/** step_mappings: artifact record (one per item). */
export interface StepMapping {
  step: string;
  startLine: number;
  endLine: number;
  /** id of the prompt-tree node this code segment implements, or null if no node matches */
  nodeId: string | null;
  /** for unmatched segments: the node under which a new step should be placed (null = top level) */
  parentId: string | null;
}

/** correspondences: selection record (one per item). */
export interface Correspondence {
  startLine: number;
  endLine: number;
  explanation: string;
}

/** selected_phrase: selection language. */
export interface SelectedPhrase {
  nodeId: string;
  text: string;
}

/** changes: selection record (one per item). */
export type Change =
  | { kind: "step-added"; path: string; after: string }
  | { kind: "step-removed"; path: string; before: string }
  | { kind: "step-edited"; path: string; before: string; after: string }
  | { kind: "code-hunk"; oldStart: number; newStart: number; removed: string[]; added: string[] };

export interface DatasetInfo {
  name: string;
  rows: number;
  columns: { name: string; dtype: string; example: string }[];
  head: string;
}

export interface ExecutionResult {
  plots: string[]; // PNG, base64
  stdout: string;
  stderr: string;
  error: string | null;
}
