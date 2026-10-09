// Mirrors server/src/types.ts (representation identifiers without version suffix).
export interface Work {
  id: string;
  title: string;
  year?: number;
  authors: string[];
  venue?: string;
  doi?: string;
  abstract?: string;
  citedByCount?: number;
  pdfUrls?: string[];
}
export interface BibEntry {
  key: string;
  raw: string;
  year?: string;
  work?: Work | null;
}
export interface PaperSummary {
  id: string;
  title: string;
  work: Work | null;
  bibliographySize: number;
}
export interface Clip {
  id: string;
  paperId: string;
  paperTitle: string;
  text: string;
  markers: string[];
  page?: number;
  createdAt: number;
}
export interface CitationContext {
  id: string;
  text: string;
  sourceWork: Work;
  cited: BibEntry[];
  relevance?: number;
}
export interface ThreadNode {
  id: string;
  level: number;
  label?: string;
  children: ThreadNode[];
  contextIds: string[];
}
export interface RunSummary {
  id: string;
  createdAt: number;
  clipIds: string[];
  status: 'running' | 'done' | 'error';
  stage?: string;
  error?: string;
  log: { t: number; stage: string; message: string }[];
  seedReferences?: Work[];
}
export interface ThreadRun extends RunSummary {
  rankedPapers?: { work: Work; score: number }[];
  contexts?: Record<string, CitationContext>;
  hierarchy?: ThreadNode;
}
export interface OutlineNode {
  id: string;
  kind: 'thread' | 'context' | 'root';
  label?: string;
  context?: CitationContext;
  children: OutlineNode[];
}
export interface Reference {
  key: string;
  title: string;
  detail: string;
  role: 'source' | 'cited';
  work?: Work | null;
  raw?: string;
  contextIds: string[];
}

/** Drag payloads (selected_nodes). */
export type DragPayload =
  | { type: 'thread'; runId: string; threadId: string }
  | { type: 'context'; runId: string; contextId: string }
  | { type: 'outline'; nodeId: string };
