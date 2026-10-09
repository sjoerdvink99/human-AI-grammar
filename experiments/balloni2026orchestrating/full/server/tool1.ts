// tool_1: DSG-based scoring (evaluate) and meta-prompt construction (compose). Deterministic.
import type { MetaPrompt, QuestionGraph, Score, ViewAnswers, ViewPrompt } from '../shared/types';
import { VIEWPOINT_SPECS } from '../shared/types';

export const WEAK_THRESHOLD = 1.0; // a view is "weak" when any question fails

/**
 * [tool_1 evaluate]: question_graphs + answers → scores.
 * DSG rule: a "yes" only counts if every question it depends on (transitively) was also answered "yes";
 * otherwise the child is invalidated. Score = valid yes / total questions.
 */
export function scoreViews(graphs: QuestionGraph[], answers: ViewAnswers[]): Score[] {
  return graphs.map((g) => {
    const a = answers.find((x) => x.viewpoint === g.viewpoint)?.answers ?? {};
    const byId = new Map(g.questions.map((q) => [q.id, q]));
    const memo = new Map<string, boolean>();
    const valid = (id: string, seen = new Set<string>()): boolean => {
      if (memo.has(id)) return memo.get(id)!;
      if (seen.has(id)) return false; // cycle guard
      seen.add(id);
      const q = byId.get(id);
      const ok = !!q && a[id] === 'yes' && q.dependsOn.every((p) => !byId.has(p) || valid(p, seen));
      memo.set(id, ok);
      return ok;
    };
    const passed: string[] = [];
    const failed: string[] = [];
    const skipped: string[] = [];
    for (const q of g.questions) {
      if (valid(q.id)) passed.push(q.id);
      else if (a[q.id] === 'yes') skipped.push(q.id);
      else failed.push(q.id);
    }
    const score = g.questions.length ? passed.length / g.questions.length : 0;
    return { viewpoint: g.viewpoint, score, passed, failed, skipped };
  });
}

/**
 * [tool_1 compose]: view_prompts + scores (+ question text) → meta_prompts for weak views only.
 */
export function composeMetaPrompts(viewPrompts: ViewPrompt[], scores: Score[], graphs: QuestionGraph[]): MetaPrompt[] {
  const out: MetaPrompt[] = [];
  for (const s of scores) {
    if (s.score >= WEAK_THRESHOLD) continue;
    const vp = viewPrompts.find((p) => p.viewpoint === s.viewpoint);
    const g = graphs.find((x) => x.viewpoint === s.viewpoint);
    if (!vp || !g) continue;
    const q = (id: string) => g.questions.find((x) => x.id === id)?.question ?? id;
    const missing = [...s.failed, ...s.skipped].map((id) => `- ${q(id)}`).join('\n');
    const ok = s.passed.map((id) => `- ${q(id)}`).join('\n') || '- (none)';
    out.push({
      viewpoint: s.viewpoint,
      text: [
        `You are improving the image prompt for the ${VIEWPOINT_SPECS[s.viewpoint].label} view of an object (${VIEWPOINT_SPECS[s.viewpoint].hint}).`,
        `Current prompt:\n"${vp.prompt}"`,
        `Its consistency score is ${(s.score * 100).toFixed(0)}%.`,
        `These checks FAILED in the generated image (details missing or wrong):\n${missing}`,
        `These checks passed and must stay true:\n${ok}`,
        `Rewrite the prompt so an image editor fixes the failed details for this viewpoint: name each missing or wrong detail explicitly, say where in the image it should appear, and keep it concise (at most 3 sentences). Do not describe details that cannot be seen from this viewpoint.`,
      ].join('\n\n'),
    });
  }
  return out;
}
