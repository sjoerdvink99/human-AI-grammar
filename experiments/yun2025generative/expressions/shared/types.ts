// Typed application state, named after the design's identifiers (without version suffix).

// ---------- Space (processes 1–5) ----------

/** space_pages: one page of the knowledge space */
export interface SpacePage {
  id: string;
  title: string;
  body: string;
  updatedAt: string;
}

/** page_summaries */
export interface PageSummary {
  pageId: string;
  summary: string;
  bodyHash: string;
  createdAt: string;
}

/** A passage of a page (retrieved_chunks, topic_chunks, supporting_chunks, focused_chunks) */
export interface Chunk {
  id: string;
  pageId: string;
  pageTitle: string;
  text: string;
}

/** source_links: selection record pointing into space_pages */
export interface SourceLink {
  n: number;
  pageId: string;
  pageTitle: string;
  chunkId: string;
  snippet: string;
}

/** answer + source_links (process 2) */
export interface QAResult {
  id: string;
  question: string;
  answer: string;
  sourceLinks: SourceLink[];
  retrievedChunks: Chunk[];
  grounded: boolean;
  createdAt: string;
}

/** sticky_notes */
export interface StickyNote {
  id: string;
  topic: string;
  text: string;
  pageIds: string[];
}

/** a sticky note placed on the whiteboard (spatial) */
export interface PlacedNote extends StickyNote {
  x: number;
  y: number;
  color: string;
}

export interface BoardGroup {
  topic: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

export interface FollowUp {
  id: string;
  question: string;
  answer: string;
  createdAt: string;
}

/** insights_whiteboard (v1 = automatic, process 3; v2 = focused, process 4) */
export interface Whiteboard {
  id: string;
  kind: 'auto' | 'focused';
  title: string;
  createdAt: string;
  /** topics_1 (auto) or focus_areas_1 (focused) */
  topics: string[];
  /** selected_pages_1 (focused boards only) */
  selectedPageIds?: string[];
  topicSummary: string;
  summaryBox: { x: number; y: number; w: number };
  groups: BoardGroup[];
  notes: PlacedNote[];
  width: number;
  height: number;
  followUps: FollowUp[];
}

// ---------- Reviews (processes 6–8) ----------

/** app_target */
export interface AppTarget {
  /** App Store id, App Store URL or app name */
  query: string;
  country: string;
  pages: number;
}

/** dated_reviews: one review */
export interface Review {
  id: string;
  date: string; // ISO
  rating: number | null;
  title: string;
  text: string;
  author?: string;
  version?: string;
}

export interface ReviewDataset {
  id: string;
  name: string;
  source: 'app-store' | 'upload' | 'sample';
  appId?: string;
  createdAt: string;
  reviews: Review[];
}

/** review_chunks */
export interface ReviewChunk {
  id: string;
  text: string;
}

/** review_metadata */
export interface ReviewMeta {
  chunkId: string;
  reviewId: string;
  date: string;
  month: string; // YYYY-MM
  rating: number | null;
}

/** pain_points / focused_pain_points */
export interface PainPoint {
  cluster: number; // index into cluster labels; -1 = Other
  label: string;
  description: string;
  category?: string; // target category (process 8)
  representativeQuotes: string[];
  chunkCount: number;
}

/** pain_point_counts / focused_counts */
export interface CountTable {
  months: string[];
  rows: { label: string; cluster: number; total: number; avgRating: number | null; byMonth: number[] }[];
  totalReviews: number;
}

export interface Analysis {
  id: string;
  kind: 'discover' | 'focused';
  datasetId: string;
  createdAt: string;
  params: { k?: number; targetCategories?: string[] };
  painPoints: PainPoint[];
  counts: CountTable;
}

// ---------- Jobs (generative steps run asynchronously) ----------
export interface Job<T = unknown> {
  id: string;
  kind: string;
  status: 'running' | 'done' | 'error';
  log: string[];
  result?: T;
  error?: string;
}
