import type {
  Aggregation, Embedding, EmbeddingAspect, HumanLabel, LabelingFunction, LabelModelWeights, LlmMode, Prediction,
  Row, RowTag, Schema, SortKey, Span,
} from './core/types';

export interface Round {
  round: number;
  at: string;
  labeled: number;
  primitives: number;
  candidates: number;
  selected: number;
  coverage: number;
  accuracy: number | null;
  trigger: string;
}

/** Everything the app holds, keyed by design identifier. */
export interface AppState {
  columns: string[];
  rawRows: Array<Record<string, string>>;
  datasetName: string;
  rows: Row[]; // r1
  schema: Schema | null; // r2
  schemaVersion: number; // r2_1, r2_2, ...
  humanLabels: HumanLabel[]; // r3
  primitivesCount: number; // r4 (size only; recomputed each run)
  candidates: LabelingFunction[]; // r5
  selected: LabelingFunction[]; // r6
  weights: LabelModelWeights | null; // r7
  predictions: Prediction[]; // r8
  evidence: Span[]; // r9
  rounds: Round[];
  stale: boolean;
  autoRun: boolean;
  picked: string[]; // r10 (LF ids)
  custom: { weights: LabelModelWeights; predictions: Prediction[]; lfIds: string[] } | null; // r11 + r12
  focusedLF: string | null; // r15
  aspect: EmbeddingAspect; // r22
  embeddings: Partial<Record<EmbeddingAspect, Embedding[]>>; // r23
  clusterK: number;
  clusters: RowTag[]; // r24
  llmMode: LlmMode; // r25
  llmLabels: RowTag[]; // r26
  aggregation: Aggregation | 'off'; // r27
  sortKey: SortKey; // r30
}

export const initialState: AppState = {
  columns: [],
  rawRows: [],
  datasetName: '',
  rows: [],
  schema: null,
  schemaVersion: 0,
  humanLabels: [],
  primitivesCount: 0,
  candidates: [],
  selected: [],
  weights: null,
  predictions: [],
  evidence: [],
  rounds: [],
  stale: false,
  autoRun: true,
  picked: [],
  custom: null,
  focusedLF: null,
  aspect: 'topic',
  embeddings: {},
  clusterK: 4,
  clusters: [],
  llmMode: 'few-shot-3',
  llmLabels: [],
  aggregation: 'off',
  sortKey: 'original',
};

const KEY = 'system-x-state-v1';

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...initialState, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return initialState;
}

export function saveState(s: AppState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch { /* quota: ignore */ }
}

export function clearState() {
  localStorage.removeItem(KEY);
}

const PALETTE = ['#2f6fdf', '#e0803a', '#2a9d6f', '#c2417a', '#7b5cd6', '#b8962e', '#3a9fb8', '#8a6a52', '#d1495b', '#5a7d2a'];
export function labelColor(labels: string[], label: string): string {
  const i = labels.indexOf(label);
  if (i < 0) return '#888';
  return PALETTE[i % PALETTE.length];
}
export { PALETTE };
