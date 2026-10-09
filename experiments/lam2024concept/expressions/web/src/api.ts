// Client-side types mirror server/types.ts; names follow the design identifiers.
export interface Doc { id: string; text: string; meta: Record<string, string> }
export interface Settings {
  textColumn: string; idColumn: string; sliceColumns: string[]; seed: string;
  maxInductionExamples: number; iterations: number; conceptsPerCluster: number; bulletsPerDoc: number;
  threshold: number; models: { model_1: string; model_2: string; model_4: string }; randomSeed: number;
}
export interface Concept {
  id: string; name: string; prompt: string; exampleIds: string[]; sourceBullets: string[];
  source: 'induced' | 'custom' | 'merged' | 'split' | 'edited'; round: number; version: number;
}
export type SliceFilter =
  | { kind: 'all' }
  | { kind: 'meta'; column: string; value: string }
  | { kind: 'text'; contains: string }
  | { kind: 'concept'; conceptId: string; matched: boolean };
export interface Slice { id: string; label: string; filter: SliceFilter; custom: boolean; description: string }
export interface PrevalenceCell { conceptId: string; sliceId: string; count: number; sliceSize: number; conceptTotal: number }
export interface AppState {
  datasetName: string; columns: string[]; dataset: Doc[]; settings: Settings; inductionExamples: string[];
  concepts: Concept[]; slices: Slice[]; prevalence: PrevalenceCell[];
  rounds: { round: number; examples: number; bullets: number; clusters: number; proposed: string[] }[];
  status: { running: boolean; step: string; log: string[]; error?: string };
}
export interface JudgmentRow {
  conceptId: string; docId: string; answer: string; rationale: string; highlight: string;
  text: string; matched: boolean; score: number;
}
export interface ConceptDetailData {
  concept: Concept;
  provenance: { source: string; round: number; sourceBullets: string[]; examples: { id: string; text: string; quotes: string[] }[] };
  matchingExamples: JudgmentRow[];
  prevalence: PrevalenceCell[];
}
export interface SliceDetailData {
  slice: Slice;
  examples: (Doc & { scores: Record<string, number | null> })[];
  prevalence: PrevalenceCell[];
}
export interface ConceptDraft { name: string; prompt: string; source?: Concept['source']; exampleIds?: string[]; sourceBullets?: string[] }

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    init.headers = { 'Content-Type': 'application/json' };
  }
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

export const api = {
  state: () => req<AppState>('GET', '/api/state'),
  loadSample: () => req<AppState>('POST', '/api/dataset'),
  upload: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return req<AppState>('POST', '/api/dataset', fd);
  },
  settings: (s: Partial<Settings>) => req<AppState>('POST', '/api/settings', s),
  run: () => req<AppState>('POST', '/api/run'),
  addSlice: (filter: SliceFilter, label: string) => req<AppState>('POST', '/api/slices', { filter, label }),
  removeSlice: (id: string) => req<AppState>('DELETE', `/api/slices/${encodeURIComponent(id)}`),
  concept: (id: string) => req<ConceptDetailData>('GET', `/api/concepts/${id}`),
  slice: (id: string) => req<SliceDetailData>('GET', `/api/slices/${encodeURIComponent(id)}`),
  addConcept: (d: ConceptDraft) => req<{ state: AppState; conceptId: string }>('POST', '/api/concepts', d),
  testEdit: (id: string, d: ConceptDraft) => req<{ edited: ConceptDetailData; original: ConceptDetailData }>('POST', `/api/concepts/${id}/test-edit`, d),
  merge: (ids: string[]) => req<{ merged: Concept }>('POST', '/api/merge', { ids }),
  split: (id: string) => req<{ subconcepts: Concept[] }>('POST', '/api/split', { id }),
};
