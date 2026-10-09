// Types named after the design's identifiers (r1 … r20). See PLAN.md.

/** r1 — artifact language: the document being read. */
export interface Doc {
  id: string; // "pasted:<n>" or a Semantic Scholar paperId
  title: string;
  text: string;
  paperId?: string;
  meta?: string; // authors / year line
}

/** r2 / r3 — selection language: a highlighted span of r1. */
export interface Highlight {
  id: string;
  docId: string;
  start: number;
  end: number;
  text: string;
}

/** r4 / r7 / r19 — artifact record: a paper. */
export interface Paper {
  paperId: string;
  title: string;
  year?: number | null;
  authors?: string[];
  abstract?: string | null;
  tldr?: string | null;
  citationCount?: number | null;
  url?: string | null;
}

/** r5 — artifact graph: local citation graph. */
export interface CitationEdge {
  citing: string;
  cited: string;
  contexts: string[];
}
export interface CitationGraph {
  nodes: Record<string, Paper>;
  edges: CitationEdge[];
  seedIds: string[];
}

/** r8 / r9 / r11 — snippet: a passage in which one paper talks about another. */
export interface Snippet {
  id: string;
  text: string;
  /** paper the snippet is about (cited paper), or the paper whose abstract it came from */
  paperId: string;
  /** paper the text was written in (citing paper) */
  sourcePaperId: string;
  kind: "citation-context" | "abstract";
}

/** r13 — artifact graph: hierarchical cluster tree. Leaves hold one snippet. */
export interface ClusterNode {
  id: string;
  label?: string; // r14, attached in r13_2
  summary?: string;
  snippetId?: string; // leaves only
  children: ClusterNode[];
  size: number;
}

/** Result of process 2 — one exploration round. */
export interface Exploration {
  id: string;
  createdAt: number;
  docId: string;
  docTitle: string;
  spans: Highlight[]; // r3
  seeds: Paper[]; // r4
  papers: Record<string, Paper>; // r7 + graph nodes needed for display
  snippets: Record<string, Snippet>; // r11
  tree: ClusterNode; // r13_2
  scores: Record<string, number>; // r6
  themes: string[]; // axes of r10/r12
}

/** r17 — artifact graph: the user's outline. */
export interface OutlineNode {
  id: string;
  kind: "heading" | "snippet";
  text: string;
  snippet?: Snippet;
  papers?: Paper[]; // papers the item refers to
  children: OutlineNode[];
}

/** Progress events streamed from /api/explore (NDJSON). */
export type ExploreEvent =
  | { type: "step"; step: string; actor: string; message: string }
  | { type: "data"; key: string; value: unknown }
  | { type: "done"; exploration: Exploration }
  | { type: "error"; message: string };
