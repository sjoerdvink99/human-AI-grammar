// Types named after the design's representations (identifier without version).

/** A bibliography entry inside a paper. */
export interface BibEntry {
  key: string; // e.g. "bib.bib12"
  label: string; // "[12]" or "Lee et al. (2022)"
  title: string;
  authors: string;
  year?: number;
  arxivId?: string;
  raw: string;
}

export type Segment = { kind: "text"; text: string } | { kind: "cite"; text: string; keys: string[] };

export interface Paragraph {
  id: string;
  segments: Segment[];
}

export interface Section {
  title: string;
  paragraphs: Paragraph[];
}

/** paper: artifact language — a full text the human reads (or an abstract when no full text exists). */
export interface Paper {
  id: string; // "arxiv:1706.03762" or "openalex:W..."
  arxivId?: string;
  openalexId?: string;
  title: string;
  authors: string;
  year?: number;
  abstract?: string;
  sections: Section[];
  bibliography: Record<string, BibEntry>;
  fullText: boolean;
}

/** saved_clips: selection language — a passage the human highlighted. */
export interface Clip {
  id: string;
  text: string;
  paperId: string;
  paperTitle: string;
  citeKeys: string[];
  cites: BibEntry[];
  createdAt: number;
}

/** seed_references / graph nodes: artifact record. */
export interface WorkRecord {
  id: string; // OpenAlex short id "W123"
  title: string;
  year?: number;
  authors: string;
  abstract?: string;
  arxivId?: string;
  doi?: string;
  citedByCount?: number;
}

/** citation_graph: artifact graph. */
export interface CitationGraph {
  nodes: WorkRecord[];
  edges: { from: string; to: string }[]; // citing -> cited
  seeds: string[];
}

/** ranked_papers: artifact record. */
export interface RankedPaper {
  work: WorkRecord;
  score: number;
  isSeed: boolean;
}

/** A cited work inside a citation context. */
export interface CitedRef {
  key: string;
  label: string;
  title: string;
  authors: string;
  year?: number;
  arxivId?: string;
}

/** citation_contexts: artifact record. */
export interface CitationContext {
  id: string;
  sentence: string;
  section: string;
  citingPaper: { id: string; title: string; arxivId?: string; year?: number };
  cited: CitedRef[];
  relevance?: number; // set by tool_5 select
}

/** thread_hierarchy: artifact graph (a tree). thread_labels are attached as label/summary. */
export interface ThreadNode {
  id: string;
  label?: string;
  summary?: string;
  contextIds: string[]; // all contexts under this node
  children: ThreadNode[];
}

export interface ThreadResult {
  seedReferences: WorkRecord[];
  graphStats: { nodes: number; edges: number };
  rankedPapers: RankedPaper[];
  sourceDocuments: { id: string; title: string; arxivId?: string }[];
  contexts: Record<string, CitationContext>; // relevant contexts
  hierarchy: ThreadNode; // thread_hierarchy_2
  clipIds: string[];
  createdAt: number;
}

/** outline: artifact graph. */
export interface OutlineNode {
  id: string;
  text: string;
  contextIds: string[];
  children: OutlineNode[];
}

/** references: artifact record. */
export interface Reference {
  n: number;
  key: string; // dedupe key
  title: string;
  authors: string;
  year?: number;
  arxivId?: string;
  contextIds: string[];
}

export interface JobStatus {
  id: string;
  state: "running" | "done" | "error";
  log: { t: number; step: string; msg: string }[];
  result?: ThreadResult;
  error?: string;
}
