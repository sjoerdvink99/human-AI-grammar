import type { Filters, PredictionRow, Prompt } from '../../shared/types';

/** Prompts kept by the subject filter (prompts without a subject are always kept). */
export function visiblePrompts(prompts: Prompt[], filters: Filters): Prompt[] {
  return prompts.filter((p) => p.subject === '' || filters.subjects.includes(p.subject));
}

/** [tool_1 select]: predictions_1 + filters_1 -> filtered_predictions_1 */
export function filterPredictions(predictions: PredictionRow[], prompts: Prompt[], filters: Filters): PredictionRow[] {
  const visible = new Set(visiblePrompts(prompts, filters).map((p) => p.id));
  const rows = predictions.filter((r) => visible.has(r.promptId));
  if (filters.setMode === 'all') return rows;
  const promptsPerWord = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!promptsPerWord.has(r.word)) promptsPerWord.set(r.word, new Set());
    promptsPerWord.get(r.word)!.add(r.promptId);
  }
  return rows.filter((r) => {
    const n = promptsPerWord.get(r.word)!.size;
    return filters.setMode === 'shared' ? n === visible.size : n === 1;
  });
}
