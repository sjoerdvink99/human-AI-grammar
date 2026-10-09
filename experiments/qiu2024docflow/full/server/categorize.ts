// process 5 / 6: question-based document categorization
import type { CategorizeRequest, CategorizeResponse, EmbeddingNetwork } from '../shared/types.js';
import { cluster } from './cluster.js';
import { docText, getCorpus } from './corpus.js';
import { chunk, getEmbeddingSet } from './embeddings.js';
import { callModelJSON } from './model/provider.js';
import { answerEncoderPrompt, extractiveQAPrompt, type DocInput } from './model/prompts.js';
import { asConcepts, Concepts, STOPWORDS, tokenize, vectorize } from './vectorize.js';

const BATCH = Number(process.env.QA_BATCH ?? 12);
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Enforce that an answer is extractive: return the verbatim span from the document, or the document
 * sentence with the greatest word overlap when the model paraphrased, or '' when nothing overlaps.
 */
export function toVerbatimSpan(doc: string, answer: string): string {
  const a = norm(answer);
  if (!a) return '';
  const flat = doc.replace(/\s+/g, ' ');
  const at = flat.toLowerCase().indexOf(a);
  if (at >= 0) return flat.slice(at, at + a.length);
  const want = new Set(tokenize(answer));
  if (!want.size) return '';
  let best = '', bestScore = 0;
  for (const s of flat.split(/(?<=[.!?;])\s+/)) {
    const toks = tokenize(s);
    const overlap = toks.filter((t) => want.has(t)).length / want.size;
    if (overlap > bestScore) { bestScore = overlap; best = s.trim(); }
  }
  return bestScore >= 0.5 ? best : '';
}

/** [model_2 extract] documents + category_question → answers */
export async function extractAnswers(question: string, docs: DocInput[], model: EmbeddingNetwork, onProgress: (p: number, m: string) => void) {
  const answers: Record<string, string> = {};
  let done = 0;
  await Promise.all(
    chunk(docs, BATCH).map(async (b) => {
      const res = await callModelJSON(
        { role: 'model_2', model, prompt: extractiveQAPrompt(question, b) },
        (v: any) => {
          if (!Array.isArray(v?.answers)) throw new Error('missing answers');
          return v.answers as { id: string; answer: string }[];
        },
      );
      const byId = new Map(res.map((r) => [String(r.id), String(r.answer ?? '')]));
      for (const d of b) answers[d.id] = toVerbatimSpan(d.text, byId.get(d.id) ?? '');
      done += b.length;
      onProgress(0.6 * (done / docs.length), `extracted answers ${done}/${docs.length}`);
    }),
  );
  return answers;
}

/** [model_2 translate] answers → answer_embeddings */
export async function encodeAnswers(question: string, answers: Record<string, string>, model: EmbeddingNetwork, onProgress: (p: number, m: string) => void) {
  const items = Object.entries(answers).filter(([, a]) => a).map(([id, text]) => ({ id, text }));
  const concepts = new Map<string, Concepts>();
  let done = 0;
  await Promise.all(
    chunk(items, 30).map(async (b) => {
      const res = await callModelJSON(
        { role: 'model_2', model, prompt: answerEncoderPrompt(question, b) },
        (v: any) => {
          if (!Array.isArray(v?.answers)) throw new Error('missing answers');
          return v.answers as { id: string; concepts: unknown }[];
        },
      );
      for (const r of res) {
        try { concepts.set(String(r.id), asConcepts(r.concepts)); } catch { /* text-only fallback */ }
      }
      done += b.length;
      onProgress(0.6 + 0.3 * (done / items.length), `encoded answers ${done}/${items.length}`);
    }),
  );
  return new Map(items.map((i) => [i.id, vectorize(i.text, concepts.get(i.id) ?? [], 0.6, 1)]));
}

/** [tool_1 extract] category_names from frequent, distinctive words in each group's answers. */
export function nameCategories(question: string, answers: Record<string, string>, memberships: Record<string, number>, k: number): string[] {
  const qWords = new Set(tokenize(question));
  const counts: Map<string, number>[] = Array.from({ length: k }, () => new Map());
  const surface = new Map<string, string>();
  const total = new Map<string, number>();
  for (const [id, c] of Object.entries(memberships)) {
    const words = new Set<string>();
    for (const w of (answers[id] ?? '').toLowerCase().match(/[a-z0-9][a-z0-9\-]+/g) ?? []) {
      const t = tokenize(w)[0];
      if (!t || qWords.has(t) || STOPWORDS.has(w)) continue;
      if (!surface.has(t)) surface.set(t, w);
      words.add(t);
    }
    for (const t of words) {
      counts[c].set(t, (counts[c].get(t) ?? 0) + 1);
      total.set(t, (total.get(t) ?? 0) + 1);
    }
  }
  const used = new Set<string>();
  return counts.map((m, i) => {
    const ranked = [...m.entries()]
      .map(([t, n]) => [t, n * (n / (total.get(t) ?? n))] as const)
      .sort((a, b) => b[1] - a[1])
      .map(([t]) => surface.get(t)!);
    let name = ranked.slice(0, 2).join(', ') || `category ${i + 1}`;
    if (used.has(name)) name = ranked.slice(0, 3).join(', ') || `${name} (${i + 1})`;
    if (used.has(name)) name = `${name} (${i + 1})`;
    used.add(name);
    return name;
  });
}

export async function categorize(req: CategorizeRequest, onProgress: (p: number, m: string) => void): Promise<CategorizeResponse> {
  const set = getEmbeddingSet(req.embeddingId)!;
  const corpus = getCorpus(set.corpusId);
  const byId = new Map(corpus.rows.map((r) => [r.__id, r]));
  const docs = req.docIds.filter((id) => byId.has(id)).map((id) => ({ id, text: docText(byId.get(id)!, set.settings.textFields) }));
  if (!docs.length) throw new Error('no input documents to categorize');
  const model = set.settings.network;
  const answers = await extractAnswers(req.question, docs, model, onProgress);
  const answerEmb = await encodeAnswers(req.question, answers, model, onProgress);
  onProgress(0.92, 'clustering answers (tool_3)');
  // [tool_3 assign]
  const ids = [...answerEmb.keys()];
  const assign = cluster(ids.map((id) => answerEmb.get(id)!), req.settings.k);
  const memberships: Record<string, number> = {};
  ids.forEach((id, i) => (memberships[id] = assign[i]));
  const k = ids.length ? Math.max(...assign) + 1 : 0;
  const names = nameCategories(req.question, answers, memberships, k);
  const unanswered = docs.filter((d) => !answers[d.id]);
  if (unanswered.length) {
    names.push('(no answer)');
    for (const d of unanswered) memberships[d.id] = k;
  }
  return { answers, memberships, names };
}
