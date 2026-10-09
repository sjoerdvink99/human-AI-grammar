import { cosine, norm } from './vec';

/**
 * tool_2 match: question_embedding + aligned_document_embeddings -> retrieved_documents + relevance_scores.
 * `rows[i]` is the corpus row of `vectors[i]`. Returns ranked rows with cosine scores.
 */
export function matchTopK(
  questionEmbedding: number[],
  vectors: number[][],
  rows: number[],
  topK: number,
  minScore = 0,
): { rows: number[]; scores: number[] } {
  // A question without topical content (e.g. "What solution is proposed?") embeds to all zeros; then rank by
  // how much question-relevant content each aligned embedding carries (its magnitude, scaled to [0,1]).
  const generic = norm(questionEmbedding) === 0;
  const maxNorm = Math.max(...vectors.map(norm), 1e-9);
  const ranked = vectors
    .map((v, i) => ({ row: rows[i], score: generic ? norm(v) / maxNorm : cosine(questionEmbedding, v) }))
    // documents whose aligned embedding is all zeros (irrelevant to the question) never match
    .filter((r) => r.score > 0 && r.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
  return { rows: ranked.map((r) => r.row), scores: ranked.map((r) => r.score) };
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** tool_1 match: corpus + keyword -> keyword_documents (rows containing the keyword, with hit counts). */
export function keywordMatch(
  texts: string[],
  keyword: string,
  opts: { caseSensitive: boolean; wholeWord: boolean },
): { rows: number[]; hits: number[] } {
  const terms = keyword.trim();
  if (!terms) return { rows: [], hits: [] };
  const body = escapeRe(terms);
  const re = new RegExp(opts.wholeWord ? `\\b${body}\\b` : body, opts.caseSensitive ? 'g' : 'gi');
  const rows: number[] = [];
  const hits: number[] = [];
  texts.forEach((t, i) => {
    const m = t.match(re);
    if (m?.length) {
      rows.push(i);
      hits.push(m.length);
    }
  });
  return { rows, hits };
}

export function highlightRegex(keyword: string, caseSensitive: boolean, wholeWord: boolean) {
  const body = escapeRe(keyword.trim());
  return new RegExp(`(${wholeWord ? `\\b${body}\\b` : body})`, caseSensitive ? 'g' : 'gi');
}
