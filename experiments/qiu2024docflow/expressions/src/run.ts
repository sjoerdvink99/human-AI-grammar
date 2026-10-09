// Runners: each node kind's "Run" executes the transformations of its process, in design order.
import { api } from './api';
import { outputOf, upstream, useApp } from './store';
import { nameCategories } from './tools/categories';
import { docText } from './tools/csv';
import { assignCategories } from './tools/kmeans';
import { umapLayout } from './tools/layout';
import { keywordMatch, matchTopK } from './tools/match';
import { filterByThreshold, rowsInCategories } from './tools/select';
import type {
  CategorizeOutput,
  CategorizeSettings,
  Categorization,
  EmbedOutput,
  EmbeddingSettings,
  KeywordSettings,
  MapSettings,
  NodeKind,
  RefineOutput,
  RefineSettings,
  SearchOutput,
  SearchSettings,
  ThresholdOutput,
  ThresholdSettings,
} from './types';

class RunError extends Error {}

/** corpus_1 lives in global state; a corpus node only has to be connected upstream. */
function needCorpusNode(nodeId: string) {
  if (!upstream(nodeId, ['corpus'])) throw new RunError('Connect a Corpus node upstream.');
}

function ctx(nodeId: string) {
  const st = useApp.getState();
  const node = st.nodes.find((n) => n.id === nodeId);
  if (!node) throw new RunError('node not found');
  const corpus = st.corpus;
  if (!corpus) throw new RunError('Load a corpus first.');
  const step = (s: string) => st.setStatus(nodeId, { running: true, step: s });
  return { node, corpus, step, settings: node.data.settings as unknown };
}

function need<T>(nodeId: string, kinds: NodeKind[], what: string): { id: string; out: T } {
  const n = upstream(nodeId, kinds);
  if (!n) throw new RunError(`Connect a ${what} node upstream.`);
  const out = outputOf<T>(n.id);
  if (!out) throw new RunError(`Run the upstream “${what}” node first.`);
  return { id: n.id, out };
}

/** Shared by P5 and P6: model_2 extract → model_2 translate → tool_3 assign → tool_1 extract */
async function categorizeRows(
  rows: number[],
  texts: string[],
  s: { question: string; k: number | 'auto'; maxWords: number; facets: number },
  step: (s: string) => void,
): Promise<Categorization> {
  step(`model_2 extract: answering for ${rows.length} documents`);
  const { answers } = await api.answers(s.question, texts, s.maxWords);
  step('model_2 translate: embedding answers');
  const { facets, vectors } = await api.answerEmbeddings(s.question, answers, s.facets);
  step('tool_3 assign: clustering');
  const memberships = assignCategories(vectors, s.k);
  const { names, topAnswers } = nameCategories(answers, memberships);
  return { question: s.question, rows, answers, facets, answerEmbeddings: vectors, memberships, names, topAnswers };
}

/** question → question embedding → aligned embeddings → match, shared by P2 and P6 */
async function retrieve(
  question: string,
  rows: number[],
  texts: string[],
  axes: string[],
  topK: number,
  minScore: number,
  batchSize: number,
  step: (s: string) => void,
) {
  step('model_1 translate: embedding question');
  const { vector: questionEmbedding } = await api.embedQuestion(question, axes);
  step(`model_1 translate: aligning ${rows.length} documents to the question`);
  const { vectors: aligned } = await api.align(texts, question, axes, batchSize);
  step('tool_2 match');
  const m = matchTopK(questionEmbedding, aligned, rows, topK, minScore);
  return { questionEmbedding, aligned, ...m };
}

const runners: Record<NodeKind, (id: string) => Promise<unknown>> = {
  corpus: async (id) => {
    const { corpus } = ctx(id);
    return { rows: corpus.rows.length };
  },

  // P1: corpus + embedding_settings -[model_1 translate]-> document_embeddings
  embed: async (id) => {
    const { corpus, step, settings } = ctx(id);
    needCorpusNode(id);
    const s = settings as EmbeddingSettings;
    const axes = s.axes.map((a) => a.trim()).filter(Boolean);
    if (axes.length < 2) throw new RunError('Specify at least two embedding axes.');
    step(`model_1 translate: embedding ${corpus.rows.length} documents`);
    const texts = corpus.rows.map((_, i) => docText(corpus, i));
    const { vectors } = await api.embed(texts, axes, s.batchSize);
    return { axes, vectors } satisfies EmbedOutput;
  },

  // P2: question + retrieval_settings → … → retrieved_documents + relevance_scores
  search: async (id) => {
    const { corpus, step, settings } = ctx(id);
    const s = settings as SearchSettings;
    if (!s.question.trim()) throw new RunError('Type a question.');
    const emb = need<EmbedOutput>(id, ['embed'], 'Embed documents').out;
    const rows = corpus.rows.map((_, i) => i);
    const texts = rows.map((r) => docText(corpus, r));
    const r = await retrieve(s.question, rows, texts, emb.axes, s.topK, s.minScore, 15, step);
    return { question: s.question, questionEmbedding: r.questionEmbedding, alignedEmbeddings: r.aligned, rows: r.rows, scores: r.scores } satisfies SearchOutput;
  },

  // P3: relevance_scores + retrieval_threshold -[tool_1 select]-> retrieved_documents_2
  threshold: async (id) => {
    const s = ctx(id).settings as ThresholdSettings;
    const src = need<SearchOutput>(id, ['search'], 'Semantic search').out;
    return filterByThreshold(src.rows, src.scores, s.threshold) satisfies ThresholdOutput;
  },

  // P4: corpus + keyword -[tool_1 match]-> keyword_documents
  keyword: async (id) => {
    const { corpus, settings } = ctx(id);
    needCorpusNode(id);
    const s = settings as KeywordSettings;
    if (!s.keyword.trim()) throw new RunError('Type a keyword.');
    const texts = corpus.rows.map((r) => corpus.columns.map((c) => r[c]).join(' '));
    return { keyword: s.keyword, ...keywordMatch(texts, s.keyword, s) };
  },

  // P5: retrieved_documents + category_question + category_settings → categories
  categorize: async (id) => {
    const { corpus, step, settings } = ctx(id);
    const s = settings as CategorizeSettings;
    if (!s.question.trim()) throw new RunError('Type a category question.');
    const src = need<SearchOutput | ThresholdOutput>(id, ['threshold', 'search'], 'Semantic search').out;
    if (!src.rows.length) throw new RunError('No retrieved documents to categorize.');
    const texts = src.rows.map((r) => docText(corpus, r));
    return (await categorizeRows(src.rows, texts, s, step)) satisfies CategorizeOutput;
  },

  // P6: chosen_categories → category_documents → next_question → … → nested categories
  refine: async (id) => {
    const { corpus, step, settings } = ctx(id);
    const s = settings as RefineSettings;
    const cat = need<CategorizeOutput>(id, ['categorize'], 'Categorize').out;
    if (!s.chosen.length) throw new RunError('Choose at least one category.');
    if (!s.question.trim()) throw new RunError('Type a follow-up question.');
    const embNode = upstream(id, ['embed']);
    const emb = outputOf<EmbedOutput>(embNode?.id);
    if (!emb) throw new RunError('Run the upstream “Embed documents” node first.');
    step('tool_1 select: documents in chosen categories');
    const categoryRows = rowsInCategories(cat.rows, cat.memberships, s.chosen);
    const texts = categoryRows.map((r) => docText(corpus, r));
    const r = await retrieve(s.question, categoryRows, texts, emb.axes, s.topK, 0, 15, step);
    if (!r.rows.length) throw new RunError('The follow-up question matched no documents.');
    const nested = await categorizeRows(r.rows, r.rows.map((row) => docText(corpus, row)), s, step);
    return { ...nested, chosen: [...s.chosen], categoryRows, questionEmbedding: r.questionEmbedding, scores: r.scores } satisfies RefineOutput;
  },

  // P7: document_embeddings -[tool_4 translate]-> map_layout
  map: async (id) => {
    const { step, settings } = ctx(id);
    const s = settings as MapSettings;
    const emb = need<EmbedOutput>(id, ['embed'], 'Embed documents').out;
    step('tool_4 translate: UMAP layout');
    await new Promise((r) => setTimeout(r, 10));
    return { layout: umapLayout(emb.vectors, s.nNeighbors, s.minDist), selected: [] };
  },

  // P8: computed reactively in the Flow panel from flow_extent (tool_1 compose is cheap)
  flow: async (id) => {
    need<RefineOutput>(id, ['refine'], 'Refine categories');
    return { selection: null };
  },
};

export async function runNode(id: string) {
  const st = useApp.getState();
  const node = st.nodes.find((n) => n.id === id);
  if (!node) return;
  st.setStatus(id, { running: true, step: 'starting' });
  try {
    const out = await runners[node.data.kind](id);
    useApp.getState().setOutput(id, out);
    useApp.getState().setStatus(id, { running: false });
  } catch (e) {
    useApp.getState().setStatus(id, { running: false, error: (e as Error).message });
  }
}
