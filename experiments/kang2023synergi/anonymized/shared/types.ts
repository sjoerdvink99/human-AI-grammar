// Typed representations, named after the design identifiers (r1 … r20).

/** r1: artifact language — the document being read. */
export interface Document { id: string; title: string; text: string }

/** r2: selection language — one highlight in a document. r3 is a subset of these. */
export interface Highlight { id: string; docId: string; docTitle: string; start: number; end: number; text: string }

/** r4: artifact record — a query term extracted from the focus highlights. */
export interface QueryTerm { term: string; tfidf: number; highlightIds: string[] }

/** Generic node-link graph (r5, r13, r17). */
export interface GraphNode { id: string; label: string; weight?: number; cluster?: number; isQuery?: boolean; x?: number; y?: number }
export interface GraphEdge { source: string; target: string; weight: number; label?: string }
export interface Graph { nodes: GraphNode[]; edges: GraphEdge[] }

/** r5: artifact graph — term co-occurrence graph. */
export type TermGraph = Graph;

/** r6: artifact numeric — interest weight per r5 node. */
export interface NodeWeight { id: string; weight: number }

/** r7: artifact record — a retrieved document. */
export interface DocHit { docId: string; title: string; score: number }

/** r8: artifact language — a matched passage. */
export interface Passage { id: string; docId: string; title: string; start: number; end: number; text: string; score: number }

/** r9 / r11: artifact record — a concept candidate. */
export interface Concept { id: string; concept: string; freq: number; docIds: string[]; passageIds: string[] }

/** r10 / r12: artifact numeric — concept relevance to the focus. */
export interface ConceptScore { id: string; score: number }

/** r14: label language — one generated label per cluster. */
export interface ClusterLabel { cluster: number; label: string }

/** r13: artifact graph — the concept map. */
export interface ConceptMap extends Graph {
  clusters: Array<{ cluster: number; label: string | null; nodeIds: string[] }>;
  focusHighlightIds: string[];
}

/** r16: artifact record — evidence for a concept. */
export interface Evidence { docId: string; title: string; snippet: string; start: number; end: number }

/** r17: artifact graph — the user's board. */
export type Board = Graph;

/** r19: artifact record — a document recommended for the board. */
export interface BoardDoc { docId: string; title: string; score: number; matched: string[] }

/** Trace of the exploration pipeline (process 2), every intermediate representation kept. */
export interface ExplorationTrace {
  r3_focus: Highlight[];
  r4_terms: QueryTerm[];
  r5_termGraph: TermGraph;
  r6_nodeWeights: NodeWeight[];
  r7_docHits: DocHit[];
  r8_passages: Passage[];
  r9_concepts: Concept[];
  r10_conceptScores: ConceptScore[];
  r11_topConcepts: Concept[];
  r12_topScores: ConceptScore[];
  r13_1_conceptGraph: ConceptMap;
  r14_labels: ClusterLabel[];
  r13_2_conceptMap: ConceptMap;
}
