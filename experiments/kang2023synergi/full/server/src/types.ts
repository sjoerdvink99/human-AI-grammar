// Types named after the design's representation identifiers (without version suffix).

/** A bibliography entry parsed from a PDF's reference section. */
export interface BibEntry {
  key: string; // numeric marker ("12") or author-year key ("smith2020")
  raw: string; // raw reference string
  surname?: string;
  year?: string;
  work?: Work | null; // resolved scholarly record (lazy)
}

/** Scholarly record from tool_1 (OpenAlex). */
export interface Work {
  id: string; // OpenAlex short id, e.g. W123
  title: string;
  year?: number;
  authors: string[];
  venue?: string;
  doi?: string;
  abstract?: string;
  citedByCount?: number;
  referencedWorks?: string[];
  pdfUrls?: string[];
}

/** paper: a research paper the scholar is reading. */
export interface Paper {
  id: string;
  title: string;
  pdfFile: string; // file name in data/pdfs
  work?: Work | null;
  bibliography: BibEntry[];
  createdAt: number;
}

/** saved_clips: highlighted passages describing research problems and citing prior work. */
export interface Clip {
  id: string;
  paperId: string;
  paperTitle: string;
  text: string;
  markers: string[]; // citation markers detected in the passage
  page?: number;
  createdAt: number;
}

/** citation_contexts / relevant_contexts: citing sentences extracted from source documents. */
export interface CitationContext {
  id: string;
  text: string;
  sourceWork: Work; // the paper the sentence comes from
  cited: BibEntry[]; // the references the sentence cites
  relevance?: number;
}

/** thread_hierarchy: three-level hierarchy of clustered citing sentences. */
export interface ThreadNode {
  id: string;
  level: number; // 1 = top thread, 2 = sub-thread, 3 = leaf thread
  label?: string; // thread_labels
  children: ThreadNode[];
  contextIds: string[]; // leaf contexts (for level 3), aggregated otherwise
}

export interface ThreadRun {
  id: string;
  createdAt: number;
  clipIds: string[];
  status: 'running' | 'done' | 'error';
  stage?: string;
  error?: string;
  log: { t: number; stage: string; message: string }[];
  seedReferences?: Work[];
  rankedPapers?: { work: Work; score: number }[];
  contexts?: Record<string, CitationContext>;
  hierarchy?: ThreadNode; // thread_hierarchy_2
}

/** outline: the scholar's editable hierarchical outline. */
export interface OutlineNode {
  id: string;
  kind: 'thread' | 'context' | 'root';
  label?: string;
  context?: CitationContext;
  children: OutlineNode[];
}
