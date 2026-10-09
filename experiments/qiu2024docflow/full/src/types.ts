import type { Node } from '@xyflow/react';
import type { CategorizeResponse, EmbeddingNetwork } from '../shared/types';

export type ComponentType = 'corpus' | 'encoder' | 'explorer' | 'categorizer' | 'mapper' | 'flow';

/** A set of documents flowing along a pipeline link. */
export interface DocSet {
  embeddingId: string | null;
  ids: string[];
  /** relevance_scores when the set comes from a question-based explorer */
  scores?: Record<string, number>;
}

export interface RunState {
  status: 'idle' | 'running' | 'done' | 'error';
  progress?: number;
  message?: string;
  error?: string;
}

export interface EncoderSettings { network: EmbeddingNetwork; textFields: string[] }
/** question / keyword + retrieval_settings */
export interface ExplorerSettings { query: string; threshold: number; maxResults: number; showChart: boolean }
/** category_question + category_settings + chosen_categories */
export interface CategorizerSettings { question: string; k: number | null; chosen: number[] }
export interface MapperSettings { lasso: [number, number][] | null }
/** flow_extent */
export interface FlowSettings { startId: string; endId: string }

export interface ExplorerResult {
  mode: 'question' | 'keyword';
  query: string;
  /** all candidate documents with relevance_scores (question) */
  scores?: { id: string; score: number }[];
  questionConcepts?: string[];
  /** keyword_documents (keyword) */
  matched?: string[];
  candidateIds: string[];
}
export interface CategorizerResult extends CategorizeResponse { question: string; candidateIds: string[] }
export interface MapperResult { layout: Record<string, [number, number]>; candidateIds: string[] }

export type SettingsFor = {
  corpus: Record<string, never>;
  encoder: EncoderSettings;
  explorer: ExplorerSettings;
  categorizer: CategorizerSettings;
  mapper: MapperSettings;
  flow: FlowSettings;
};

export interface NodeData extends Record<string, unknown> {
  label: string;
  settings: any;
  run: RunState;
  result?: any;
  embeddingId?: string;
}
export type PNode = Node<NodeData, ComponentType>;

export const DEFAULT_SETTINGS: { [K in ComponentType]: SettingsFor[K] } = {
  corpus: {},
  encoder: { network: 'haiku', textFields: [] },
  explorer: { query: '', threshold: 0.5, maxResults: 200, showChart: false },
  categorizer: { question: '', k: null, chosen: [] },
  mapper: { lasso: null },
  flow: { startId: '', endId: '' },
};

export const LABELS: Record<ComponentType, string> = {
  corpus: 'Corpus',
  encoder: 'Document Encoder',
  explorer: 'Document Explorer',
  categorizer: 'Document Categorizer',
  mapper: 'Document Mapper',
  flow: 'Flow Explorer',
};

export const DESCRIPTIONS: Record<ComponentType, string> = {
  corpus: 'Uploaded CSV table of documents',
  encoder: 'Embeds documents with the biomedical dual encoder (model_1)',
  explorer: 'Question (ends with ?) or keyword search; table + threshold chart',
  categorizer: 'Groups documents by extracted answers to a question (model_2)',
  mapper: '2D map of document embeddings with lasso selection',
  flow: 'Sankey of documents moving between categorizers',
};

/** Which component outputs may feed which inputs. */
export const ACCEPTS: Record<ComponentType, ComponentType[]> = {
  corpus: [],
  encoder: ['corpus'],
  explorer: ['encoder', 'explorer', 'categorizer', 'mapper'],
  categorizer: ['encoder', 'explorer', 'categorizer', 'mapper'],
  mapper: ['encoder', 'explorer', 'categorizer', 'mapper'],
  flow: [],
};
