// Process 4 — Compare Essay Strengths and Weaknesses
import { callModel } from '../llm.ts';
import type { Comparison, Essay } from '../../shared/types.ts';

/** model_1 generate~ : current_essay_1 + baseline_essay_1 → comparison_1 */
export async function compareEssays(current: Essay, baseline: Essay): Promise<Comparison> {
  const out = await callModel<{ summary: string; strengths: string[]; weaknesses: string[] }>({
    role: 'model_1 generate (comparison)',
    system:
      'You assist a human essay grader. Compare the CURRENT essay against the BASELINE essay the grader chose as a ' +
      'reference. List the current essay\'s strengths and weaknesses relative to the baseline (3–5 each, one sentence ' +
      'each, cite short quotes where useful) and a 2–3 sentence summary. This is an advisory cue only: do not assign ' +
      'scores or grades.',
    prompt: `BASELINE ESSAY "${baseline.title}":\n${baseline.text}\n\nCURRENT ESSAY "${current.title}":\n${current.text}`,
    schema: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        strengths: { type: 'array', items: { type: 'string' } },
        weaknesses: { type: 'array', items: { type: 'string' } },
      },
      required: ['summary', 'strengths', 'weaknesses'],
    },
  });
  return {
    essayId: current.id,
    baselineId: baseline.id,
    summary: String(out.summary ?? '').trim(),
    strengths: (out.strengths ?? []).map(String).filter(Boolean).slice(0, 6),
    weaknesses: (out.weaknesses ?? []).map(String).filter(Boolean).slice(0, 6),
    createdAt: new Date().toISOString(),
  };
}
