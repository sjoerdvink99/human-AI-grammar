// Process 3 — Benchmark Essays by Similarity
import { embedTexts } from '../embed.ts';
import { cosine } from '../../shared/similarity.ts';
import type { AppState, SimilarityScore } from '../../shared/types.ts';

/** Rubric-relevant content of an essay: its evidence sentences (falls back to the full text). */
export function relevantContent(state: AppState, essayId: string): string {
  const essay = state.essays.find((e) => e.id === essayId)!;
  const idx = [...new Set(state.evidenceSpans.filter((s) => s.essayId === essayId).map((s) => s.sentenceIndex))].sort((a, b) => a - b);
  return idx.length ? idx.map((i) => essay.sentences[i]).join(' ') : essay.text;
}

/**
 * model_2 translate → baseline_embedding_1 + essay_embeddings_1*
 * tool_2 match → similarity_scores_1*
 */
export async function benchmark(state: AppState, baselineId: string): Promise<SimilarityScore[]> {
  const axes = state.considerations.map((c) => c.question);
  const essays = state.essays;
  const texts = essays.map((e) => relevantContent(state, e.id));
  const essayEmbeddings = await embedTexts(texts, axes); // cached per text, so carried-forward essays are not recomputed
  const baselineEmbedding = essayEmbeddings[essays.findIndex((e) => e.id === baselineId)];
  return essays.map((e, i) => ({ essayId: e.id, score: e.id === baselineId ? 1 : cosine(baselineEmbedding, essayEmbeddings[i]) }));
}
