// Process 2: space_pages + question -> [model_2 translate] -> query_vector -> [tool_1 match]
//            -> retrieved_chunks -> [model_1 generate]~ -> answer + source_links
import type { QAResult, SourceLink } from '../../shared/types.ts';
import { newId, readJson, writeJson } from '../lib/db.ts';
import { topK } from '../lib/vector.ts';
import { callModel, embed } from '../model/provider.ts';
import { ensureSpaceIndex } from './store.ts';

const FILE = 'qa_history.json';
export const listQA = () => readJson<QAResult[]>(FILE, []);

export const QA_PROMPT = `You answer questions about a team knowledge space using ONLY the numbered excerpts provided. Cite every claim with the excerpt numbers in square brackets, e.g. [2]. If the excerpts do not contain the answer, say so plainly and do not guess. Be concise (at most ~200 words). Write plain text without Markdown formatting (simple "- " bullets are fine). List in "citations" the excerpt numbers you used.`;

const SCHEMA = {
  type: 'object',
  properties: {
    answer: { type: 'string' },
    citations: { type: 'array', items: { type: 'integer' } },
  },
  required: ['answer', 'citations'],
};

export async function answerQuestion(question: string, log: (m: string) => void): Promise<QAResult> {
  question = question.trim();
  if (!question) throw new Error('Question is empty');
  const { chunks, vectors } = await ensureSpaceIndex(log);
  if (!chunks.length) throw new Error('The space has no pages yet');

  log('Embedding question (model_2 translate)…');
  const [queryVector] = await embed([question]);

  log('Retrieving relevant passages (tool_1 match)…');
  const hits = topK(queryVector, vectors, 6);
  const retrieved = hits.map((h) => chunks[h.index]);

  log('Generating answer (model_1 generate)…');
  const context = retrieved.map((c, i) => `[${i + 1}] (page: ${c.pageTitle})\n${c.text}`).join('\n\n');
  const out = await callModel<{ answer: string; citations: number[] }>(
    { role: 'model_1', system: QA_PROMPT, prompt: `Excerpts:\n\n${context}\n\nQuestion: ${question}`, schema: SCHEMA },
    (v) => {
      const o = v as { answer?: unknown; citations?: unknown };
      if (typeof o.answer !== 'string' || !o.answer.trim()) throw new Error('Empty answer');
      return { answer: o.answer.trim(), citations: Array.isArray(o.citations) ? o.citations.map(Number) : [] };
    },
  );
  // Validation: source links must point to retrieved chunks; include numbers cited inline too.
  const inline = [...out.answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
  const cited = [...new Set([...out.citations, ...inline])].filter((n) => n >= 1 && n <= retrieved.length).sort((a, b) => a - b);
  const sourceLinks: SourceLink[] = cited.map((n) => {
    const c = retrieved[n - 1];
    return { n, pageId: c.pageId, pageTitle: c.pageTitle, chunkId: c.id, snippet: c.text.slice(0, 220) };
  });
  const result: QAResult = {
    id: newId(),
    question,
    answer: out.answer,
    sourceLinks,
    retrievedChunks: retrieved,
    grounded: sourceLinks.length > 0,
    createdAt: new Date().toISOString(),
  };
  writeJson(FILE, [result, ...listQA()].slice(0, 50));
  return result;
}
