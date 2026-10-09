// Types named after the design's identifiers (see PLAN.md / README.md).

/** r4 item: one response paragraph with inline entity/relation annotations. */
export interface Paragraph {
  uid: string;
  annotated: string;
}

/** r6 item: an entity mention. Offsets are into the paragraph's plain text (r5). */
export interface EntityRecord {
  id: string; // "N1"
  label: string; // surface text of this mention
  paragraph: number;
  start: number;
  end: number;
}

/** r7 item: a relation mention between two entities. */
export interface RelationRecord {
  id: string; // "R1"
  label: string;
  source: string; // entity id
  target: string; // entity id
  paragraph: number;
  start: number;
  end: number;
}

/** Output of tool extract for one paragraph: r5 + r6 + r7 slices. */
export interface ExtractedParagraph {
  plain: string; // r5 item
  entities: EntityRecord[]; // r6 slice
  relations: RelationRecord[]; // r7 slice
}

export interface GraphNode {
  id: string;
  label: string;
  paragraphs: number[];
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
}

/** r8 item (and r17, r34, r39, r43, r46, r52, r58, r60, r62, r65). */
export interface Graph {
  key: string;
  paragraph?: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** r9 item: evaluation of one paragraph. */
export interface ParagraphEvaluation {
  paragraph: number;
  valid: boolean;
  errors: string[];
  warnings: string[];
}

/** Highlight state: r32/r33, r37/r38, r50/r51 applied to diagrams and text. */
export interface Highlight {
  paragraph: number;
  nodeIds: string[];
  edgeIds: string[];
  spans: [number, number][];
}

/** r12–r17 for one paragraph. */
export interface SecondOpinion {
  sourceAnnotated: string; // r4 item it was produced from (staleness check)
  prompt: string; // r12
  annotated: string; // r13
}

/** r18–r20 for one paragraph. */
export interface Formalization {
  sourcePlain: string;
  prompt: string; // r18
  code: string; // r19
}
