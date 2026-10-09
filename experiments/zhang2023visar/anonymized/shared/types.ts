// Representations of the design, named after their identifiers (see PLAN.md / README.md).

/** r9 — outline (artifact graph): topic root → main ideas (sections) → supporting points. */
export interface OutlineNode {
  id: string;
  text: string;
  children: OutlineNode[];
  /** r49 — change note attached by the consistency flow (P10). */
  note?: string;
  /** origin of the node, shown as a small tag */
  source?: "model" | "notes" | "human";
}

/** r13 — draft (artifact language): one section per main idea, linked to its outline node. */
export interface DraftSection {
  nodeId: string;
  heading: string;
  text: string;
}
export type Draft = DraftSection[];

/** Text span selection inside the draft (r29, r50, r55, r60, r63 …). */
export interface DraftSpan {
  nodeId: string;
  start: number;
  end: number;
  text: string;
}

/** r43/r44/r61/r62 — selection record referring to an outline node. */
export interface NodeRef {
  nodeId: string;
  text: string;
  relation?: string;
}

/** P1 intermediate: r7 point candidates grouped by main idea. */
export interface PointGroup {
  idea: string;
  points: string[];
}
