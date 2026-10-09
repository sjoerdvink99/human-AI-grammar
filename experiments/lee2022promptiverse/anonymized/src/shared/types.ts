// Representations of the design, named after their identifiers (see PLAN.md).

/** Fixed categorical set used for r11* / r12 labels and for edges of r3 / r5. */
export const RELATIONS = [
  "is a",
  "part of",
  "causes",
  "leads to",
  "requires",
  "enables",
  "contrasts with",
  "example of",
  "characterized by",
  "related to",
] as const;
export type Relation = (typeof RELATIONS)[number];

export function isRelation(x: unknown): x is Relation {
  return typeof x === "string" && (RELATIONS as readonly string[]).includes(x);
}

export interface GraphNode {
  id: string; // stable id
  label: string; // concept text
}

export interface GraphEdge {
  id: string;
  source: string; // node id
  target: string; // node id
  relation: Relation;
  /** r13: proposition sentence attached to the link (optional for r3 edges) */
  proposition?: string;
}

/** artifact graph — used for r3 (reference graph) and r5 (user's map). */
export interface ConceptGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** r1 */
export type SourceDoc = string;
/** r2* */
export type Concepts = string[];
/** r4* */
export type ConceptSelection = string[];

/** r6*: a suggested concept with the reason it was ranked. */
export interface Suggestion {
  concept: string;
  score: number;
  overlapsWith: string[]; // map labels it shares words with
}

/** r9* / r10: a candidate link (source → target) referring into r5 / r3. */
export interface LinkCandidate {
  sourceId: string; // node id in r5
  sourceLabel: string;
  targetLabel: string;
  targetId?: string; // node id in r5 if target already in the map
  inMap: boolean;
  referenceRelation?: Relation; // relation in r3, if any
  cooccurrences: number; // sentences of r1 mentioning both
  score: number;
}

/** r14 */
export type EditSelection = { kind: "node" | "edge"; id: string } | null;

/** r15*: a chain of edge ids through r5. */
export interface Chain {
  component: number;
  edgeIds: string[];
}
/** r16*: one sentence per edge, tagged with its chain. */
export interface Sentence {
  chain: number;
  edgeId: string;
  text: string;
}
/** r17* */
export interface Paragraph {
  chains: number[]; // indices into r15
  component: number;
  text: string;
}
/** r18* */
export interface Section {
  component: number;
  heading: string;
  text: string;
}

/** model_1 extract output (r2*, r3) */
export interface ExtractResult {
  concepts: Concepts;
  graph: ConceptGraph;
}
