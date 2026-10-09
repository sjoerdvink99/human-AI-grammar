// Typed application state, named after the design's identifiers (without version suffix).

/** corpus_1: artifact tabular */
export interface Corpus {
  name: string;
  columns: string[];
  rows: Record<string, string>[];
  idColumn: string;
  /** columns concatenated into the document text that models read */
  textColumns: string[];
}

/** pipeline_1: instruction graph — node kinds a human composes. */
export type NodeKind =
  | 'corpus'
  | 'embed'
  | 'search'
  | 'threshold'
  | 'keyword'
  | 'categorize'
  | 'refine'
  | 'map'
  | 'flow';

/** embedding_settings_1: instruction record */
export interface EmbeddingSettings {
  axes: string[];
  batchSize: number;
}
/** question_1 + retrieval_settings_1 */
export interface SearchSettings {
  question: string;
  topK: number;
  minScore: number;
}
/** retrieval_threshold_1: instruction numeric */
export interface ThresholdSettings {
  threshold: number;
}
/** keyword_1: instruction language (+ matching options) */
export interface KeywordSettings {
  keyword: string;
  caseSensitive: boolean;
  wholeWord: boolean;
}
/** category_question_1 + category_settings_1 */
export interface CategorizeSettings {
  question: string;
  k: number | 'auto';
  maxWords: number;
  facets: number;
}
/** chosen_categories_1 + next_question_1 (+ settings reused from categorize) */
export interface RefineSettings {
  chosen: number[];
  question: string;
  topK: number;
  k: number | 'auto';
  maxWords: number;
  facets: number;
}
export interface MapSettings {
  nNeighbors: number;
  minDist: number;
  colorBy: string;
}
/** flow_extent_1: instruction record */
export interface FlowExtent {
  includeRoot: boolean;
  showUnselected: boolean;
  showNotRetrieved: boolean;
  minLink: number;
}

export interface SettingsByKind {
  corpus: Record<string, never>;
  embed: EmbeddingSettings;
  search: SearchSettings;
  threshold: ThresholdSettings;
  keyword: KeywordSettings;
  categorize: CategorizeSettings;
  refine: RefineSettings;
  map: MapSettings;
  flow: FlowExtent;
}

export interface PipelineNodeData extends Record<string, unknown> {
  kind: NodeKind;
  settings: SettingsByKind[NodeKind];
}

// ---- outputs (per node) ----

/** document_embeddings_1: artifact numeric (one vector per corpus row) */
export interface EmbedOutput {
  axes: string[];
  vectors: number[][];
}
/** retrieved_documents_1 + relevance_scores_1 (+ the intermediate embeddings) */
export interface SearchOutput {
  question: string;
  questionEmbedding: number[];
  alignedEmbeddings: number[][]; // aligned_document_embeddings_1, parallel to corpus rows searched
  rows: number[]; // retrieved_documents_1 as corpus row indices, ranked
  scores: number[]; // relevance_scores_1
}
/** retrieved_documents_2 */
export interface ThresholdOutput {
  rows: number[];
  scores: number[];
}
/** keyword_documents_1 */
export interface KeywordOutput {
  keyword: string;
  rows: number[];
  hits: number[];
}
/** A categorization round: answers, answer embeddings, memberships, names */
export interface Categorization {
  question: string;
  rows: number[];
  answers: string[];
  facets: string[];
  answerEmbeddings: number[][];
  memberships: number[]; // category index per row
  names: string[];
  topAnswers: string[][];
}
export type CategorizeOutput = Categorization;
/** P6 output: refined_documents_1 + nested categorization */
export interface RefineOutput extends Categorization {
  chosen: number[];
  categoryRows: number[]; // category_documents_1
  questionEmbedding: number[];
  scores: number[]; // match scores of refined rows
}
/** map_layout_1 + lasso selection */
export interface MapOutput {
  layout: [number, number][];
  selected: number[];
}
export interface FlowNode {
  id: string;
  label: string;
  level: number;
}
export interface FlowLink {
  source: string;
  target: string;
  rows: number[];
}
/** category_flow_1: artifact graph */
export interface CategoryFlow {
  nodes: FlowNode[];
  links: FlowLink[];
}
export interface FlowOutput {
  flow: CategoryFlow;
  selection: { type: 'node' | 'link'; id: string } | null;
  rows: number[]; // flow_documents_1
}

export interface NodeStatus {
  running: boolean;
  step?: string;
  error?: string;
}
