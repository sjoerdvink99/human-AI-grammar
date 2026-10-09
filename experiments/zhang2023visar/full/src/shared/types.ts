// Types shared by frontend and backend. Names follow design.json identifiers.

export type NodeKind = "claim" | "aspect" | "point" | "counterargument" | "evidence" | "goal";
export type EvidenceType = "ethos" | "pathos" | "logos" | "example";
export const EVIDENCE_TYPES: EvidenceType[] = ["ethos", "pathos", "logos", "example"];

/** One writing goal in the visual outline (a node of outline: artifact graph). */
export interface OutlineNode {
  id: string;
  text: string;
  kind: NodeKind;
  parentId: string | null;
  children: string[];
  evidenceType?: EvidenceType;
}

/** outline: artifact graph — a forest of writing goals. */
export interface Outline {
  nodes: Record<string, OutlineNode>;
  roots: string[];
}

/** One writing component of the draft, keyed by outline node id. */
export interface DraftBlock {
  text: string;
  /** node text+kind the block was generated from; differs from the node when the block is stale. */
  sourceKey: string;
}

/** draft: artifact language — prototype text, one block per outline node, shown in outline order. */
export interface Draft {
  blocks: Record<string, DraftBlock>;
}

/** discussion_points / elaboration_discussion_points item. */
export interface DiscussionPoint {
  aspect: string;
  point: string;
}

/** logical_fallacies item (evaluation). */
export interface Fallacy {
  name: string;
  explanation: string;
}

/** evidence_suggestions item. */
export interface EvidenceSuggestion {
  type: EvidenceType;
  text: string;
}

/** A component sent to the draft generator, with its ancestor chain for context. */
export interface DraftRequestItem {
  nodeId: string;
  text: string;
  kind: NodeKind;
  evidenceType?: EvidenceType;
  ancestors: { text: string; kind: NodeKind }[];
  /** set when regenerating a dependent after its parent changed (process 10). */
  dependency?: boolean;
}
