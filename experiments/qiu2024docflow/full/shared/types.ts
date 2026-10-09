// Types shared by client and server. Names follow the design's identifiers.

/** corpus: an uploaded table of documents with text and attributes */
export interface CorpusMeta {
  id: string;
  name: string;
  columns: string[];
  idColumn: string;
  size: number;
}
export type DocRow = Record<string, string> & { __id: string };
export interface Corpus extends CorpusMeta {
  rows: DocRow[];
}

/** embedding_settings: the chosen embedding network and document text fields */
export interface EmbeddingSettings {
  network: EmbeddingNetwork;
  textFields: string[];
}
export const EMBEDDING_NETWORKS = ['haiku', 'sonnet'] as const;
export type EmbeddingNetwork = (typeof EMBEDDING_NETWORKS)[number];

/** retrieval_settings: the relevance threshold and other retrieval options */
export interface RetrievalSettings {
  threshold: number;
  maxResults: number;
}

export interface EncodeResponse {
  embeddingId: string;
  count: number;
}

export interface RetrieveRequest {
  embeddingId: string;
  docIds: string[];
  question: string;
}
/** relevance_scores: similarity of every candidate document to the question (sorted desc). */
export interface RetrieveResponse {
  scores: { id: string; score: number }[];
  questionConcepts: string[];
}

/** category_settings: the chosen number of categories (null = choose automatically) */
export interface CategorySettings {
  k: number | null;
}
export interface CategorizeRequest {
  /** identifies corpus, text fields and network of the upstream encoder */
  embeddingId: string;
  docIds: string[];
  question: string;
  settings: CategorySettings;
}
export interface CategorizeResponse {
  /** answers: answer phrases extracted from each document ('' = no answer found) */
  answers: Record<string, string>;
  /** category_memberships: category index per document */
  memberships: Record<string, number>;
  /** category_names: labels for each category from frequent answer words */
  names: string[];
}

export interface ProjectRequest {
  embeddingId: string;
  docIds: string[];
}
/** map_layout: 2D projected positions of document embeddings */
export interface ProjectResponse {
  layout: Record<string, [number, number]>;
}

/** saved_pipeline: a stored configuration of components, links, layout and settings */
export interface SavedPipeline {
  version: 1;
  name: string;
  savedAt: string;
  corpusId: string | null;
  nodes: { id: string; type: string; position: { x: number; y: number }; settings: Record<string, unknown> }[];
  edges: { id: string; source: string; target: string }[];
}

export interface JobStatus<T = unknown> {
  id: string;
  status: 'running' | 'done' | 'error';
  progress: number;
  message: string;
  result?: T;
  error?: string;
}
