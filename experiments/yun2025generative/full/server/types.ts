// Typed application state, named after the design identifiers (without versions).

export type Status = 'pending' | 'running' | 'done' | 'error';

/** A text chunk of a page with its embedding (page_vectors). */
export interface Chunk {
  id: string;
  pageId: string;
  index: number;
  text: string;
  vector?: number[]; // page_vectors
}

/** One document in space_pages. */
export interface Page {
  id: string;
  title: string;
  text: string;
  addedAt: string;
  chunks: Chunk[];
  summary?: string; // page_summaries
  summaryStatus: Status;
  summaryError?: string;
}

/** source_links: a link to a supporting chunk of a page. */
export interface SourceLink {
  pageId: string;
  pageTitle: string;
  chunkId: string;
  excerpt: string;
}

export interface ChatMessage {
  id: string;
  question: string; // question / followup_question
  answer?: string; // answer / followup_answer
  sources?: SourceLink[]; // source_links
  retrieved?: SourceLink[]; // retrieved_chunks (for inspection)
  status: Status;
  error?: string;
  askedAt: string;
}

/** sticky_notes */
export interface StickyNote {
  id: string;
  theme: string;
  text: string;
  sourcePageId?: string;
  sourcePageTitle?: string;
  sourceExcerpt?: string;
  x: number;
  y: number;
}

export interface WhiteboardGroup {
  theme: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** insights_whiteboard (tool_2 layout + content). */
export interface InsightsWidget {
  id: string;
  kind: 'insights';
  mode: 'auto' | 'guided';
  title: string;
  createdAt: string;
  status: Status;
  progress?: string;
  error?: string;
  selectedPageIds: string[]; // selected_pages
  focusAreas: string[]; // focus_areas
  topics: string[]; // topics
  supporting: Record<string, SourceLink[]>; // supporting_chunks / focused_chunks
  stickyNotes: StickyNote[]; // sticky_notes
  topicSummary: string; // topic_summary
  groups: WhiteboardGroup[];
  followups: ChatMessage[]; // process 5
}

/** app_target */
export interface AppTarget {
  query: string;
  country: string;
  pages: number;
}

/** dated_reviews */
export interface Review {
  id: string;
  title: string;
  text: string;
  rating: number;
  date: string; // ISO
  author: string;
  version?: string;
}

export interface ReviewSet {
  id: string;
  appTarget: AppTarget;
  appId?: string;
  appName?: string;
  importedAt: string;
  status: Status;
  error?: string;
  reviews: Review[];
}

/** review_metadata (one per review chunk). */
export interface ReviewMetadata {
  reviewId: string;
  rating: number;
  date: string;
  cluster?: number;
}

/** pain_points / focused_pain_points */
export interface PainPoint {
  name: string;
  description: string;
  category?: string;
  clusters: number[];
  examples: string[];
}

/** pain_point_counts / focused_counts */
export interface CountTable {
  granularity: 'day' | 'week' | 'month';
  periods: string[]; // YYYY-MM-DD (day, week start) or YYYY-MM
  columns: string[]; // pain point names
  rows: { period: string; counts: Record<string, number> }[];
  totals: Record<string, number>;
}

export interface PainPointWidget {
  id: string;
  kind: 'painpoints';
  mode: 'auto' | 'guided';
  title: string;
  createdAt: string;
  reviewSetId: string;
  targetCategories: string[]; // target_categories
  status: Status;
  progress?: string;
  error?: string;
  clusterCount?: number;
  chunkCount?: number;
  painPoints: PainPoint[];
  counts?: CountTable;
}

export type Widget = InsightsWidget | PainPointWidget;

export interface Space {
  id: string;
  name: string;
  createdAt: string;
  pages: Page[];
  chat: ChatMessage[];
  reviewSets: ReviewSet[];
  widgets: Widget[];
}

export interface DB {
  spaces: Space[];
}
