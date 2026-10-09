// Component actions: each triggers the design's transformations for one component.
import type { CategorizeResponse, Corpus, EncodeResponse, ProjectResponse, RetrieveResponse } from '../shared/types';
import { api, runJob } from './api';
import { inputOf, isQuestion, lexicalMatch, topoOrder, upstreamTextFields } from './pipeline';
import { useStore } from './store';
import type { CategorizerResult, CategorizerSettings, EncoderSettings, ExplorerResult, ExplorerSettings, MapperResult } from './types';

const graph = () => {
  const s = useStore.getState();
  return { nodes: s.nodes, edges: s.edges, corpus: s.corpus };
};
const node = (id: string) => useStore.getState().nodes.find((n) => n.id === id)!;
const setRun = (id: string, run: Partial<import('./types').RunState>) =>
  useStore.getState().updateData(id, { run: { status: 'running', ...run } as any });

async function guarded(id: string, fn: () => Promise<void>) {
  setRun(id, { status: 'running', progress: 0, message: 'starting', error: undefined });
  try {
    await fn();
    setRun(id, { status: 'done' });
  } catch (e) {
    setRun(id, { status: 'error', error: (e as Error).message });
    throw e;
  }
}
const progress = (id: string) => (p: number, message: string) => setRun(id, { status: 'running', progress: p, message });

/** corpus_1 from an uploaded CSV file */
export async function uploadCorpus(file: File) {
  const c = await api<Corpus>(`/api/corpus?name=${encodeURIComponent(file.name)}`, {
    method: 'POST', body: await file.text(), headers: { 'content-type': 'text/csv' },
  });
  useStore.getState().setCorpus(c);
  return c;
}
export async function loadSampleCorpus() {
  const c = await api<Corpus>('/api/corpus/sample', { method: 'POST' });
  useStore.getState().setCorpus(c);
  return c;
}

/** process 1: [model_1 translate] → document_embeddings */
export function runEncoder(id: string) {
  return guarded(id, async () => {
    const { corpus } = graph();
    if (!corpus) throw new Error('load a corpus first');
    if (!inputOf(graph(), id)) throw new Error('connect a Corpus component to this encoder');
    const settings = node(id).data.settings as EncoderSettings;
    if (!settings.textFields.length) throw new Error('choose at least one text field');
    const r = await runJob<EncodeResponse>('/api/encode', { corpusId: corpus.id, settings }, progress(id));
    useStore.getState().updateData(id, { embeddingId: r.embeddingId });
  });
}

/** process 2 (question) or process 4 (keyword), decided by the trailing question mark. */
export function runExplorer(id: string) {
  return guarded(id, async () => {
    const g = graph();
    const input = inputOf(g, id);
    if (!input) throw new Error('connect an input to this explorer');
    const s = node(id).data.settings as ExplorerSettings;
    const query = s.query.trim();
    if (!query) {
      useStore.getState().updateData(id, { result: undefined });
      return;
    }
    let result: ExplorerResult;
    if (isQuestion(query)) {
      if (!input.embeddingId) throw new Error('question-based retrieval needs embedded documents (connect via a Document Encoder)');
      const r = await runJob<RetrieveResponse>('/api/retrieve', { embeddingId: input.embeddingId, docIds: input.ids, question: query }, progress(id));
      result = { mode: 'question', query, scores: r.scores, questionConcepts: r.questionConcepts, candidateIds: input.ids };
    } else {
      const matched = lexicalMatch(g.corpus!.rows, input.ids, query, upstreamTextFields(g, id));
      result = { mode: 'keyword', query, matched, candidateIds: input.ids };
    }
    useStore.getState().updateData(id, { result });
  });
}

/** process 5 / 6: [model_2 extract] → [model_2 translate] → [tool_3 assign] → [tool_1 extract] */
export function runCategorizer(id: string) {
  return guarded(id, async () => {
    const input = inputOf(graph(), id);
    if (!input?.embeddingId) throw new Error('connect embedded documents to this categorizer');
    if (!input.ids.length) throw new Error('the input has no documents');
    const s = node(id).data.settings as CategorizerSettings;
    if (!s.question.trim()) throw new Error('enter a categorization question');
    const r = await runJob<CategorizeResponse>(
      '/api/categorize',
      { embeddingId: input.embeddingId, docIds: input.ids, question: s.question.trim(), settings: { k: s.k } },
      progress(id),
    );
    const result: CategorizerResult = { ...r, question: s.question.trim(), candidateIds: input.ids };
    const keepChosen = (node(id).data.result as CategorizerResult | undefined)?.question === result.question;
    useStore.getState().updateData(id, { result });
    if (!keepChosen) useStore.getState().updateSettings(id, { chosen: [] });
  });
}

/** process 7: [tool_4 translate] → map_layout */
export function runMapper(id: string) {
  return guarded(id, async () => {
    const input = inputOf(graph(), id);
    if (!input?.embeddingId) throw new Error('connect embedded documents to this mapper');
    const r = await api<ProjectResponse>('/api/project', { json: { embeddingId: input.embeddingId, docIds: input.ids } });
    const result: MapperResult = { layout: r.layout, candidateIds: input.ids };
    useStore.getState().updateData(id, { result });
  });
}

/** Re-execute every component in pipeline order (used to resume a restored pipeline). */
export async function runAll() {
  for (const id of topoOrder(graph())) {
    const n = node(id);
    try {
      if (n.type === 'encoder') await runEncoder(id);
      else if (n.type === 'explorer' && (n.data.settings as ExplorerSettings).query.trim()) await runExplorer(id);
      else if (n.type === 'categorizer' && (n.data.settings as CategorizerSettings).question.trim()) await runCategorizer(id);
      else if (n.type === 'mapper') await runMapper(id);
    } catch {
      /* error is shown on the component; continue with independent branches */
    }
  }
}
