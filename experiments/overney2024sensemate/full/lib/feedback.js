// Tool compose steps that turn user input into feedback records (P7, P8, P9).
import { contiguousRuns, cleanIndices } from './text.js';

export const MAX_QUESTIONS = 5;

/** P8 [tool compose]: recommendation_1 (+ rejection) -> questions_1* (yes/no, at most five). */
export function composeQuestions(recommendation, words) {
  const runs = contiguousRuns(recommendation.rationale);
  return runs.slice(0, MAX_QUESTIONS).map((run) => {
    const phrase = run.map((i) => words[i]).join(' ');
    return { indices: run, phrase, question: `Is "${phrase}" related to the theme "${recommendation.name}"?` };
  });
}

/** P7 [tool compose]: snippet_1 + corrected_rationale_1 -> rationale_feedback_1 */
export function composeRationaleFeedback({ snippetId, themeId, original, corrected, n }) {
  const orig = cleanIndices(original, n);
  const corr = cleanIndices(corrected, n);
  return {
    type: 'rationale_correction',
    snippetId,
    themeId,
    original_rationale: orig,
    corrected_rationale: corr,
    added: corr.filter((i) => !orig.includes(i)),
    removed: orig.filter((i) => !corr.includes(i)),
    createdAt: new Date().toISOString(),
  };
}

/** P8 feedback record: recommendation_1 + answers_1* */
export function composeAnswersFeedback({ snippetId, themeId, questions, answers }) {
  const valid = ['yes', 'no'];
  return {
    type: 'rationale_questions',
    snippetId,
    themeId,
    items: questions.slice(0, MAX_QUESTIONS).map((q, k) => ({
      phrase: q.phrase,
      indices: q.indices,
      answer: valid.includes(answers[k]) ? answers[k] : null, // answers are optional
    })),
    createdAt: new Date().toISOString(),
  };
}

/** P9 [tool compose]: snippet_1 + missed_theme_1 + missed_theme_rationale_1 -> missed_theme_feedback_1 */
export function composeMissedThemeFeedback({ snippetId, themeId, indices, words }) {
  const sel = cleanIndices(indices, words.length);
  return {
    type: 'missed_theme',
    snippetId,
    themeId,
    missed_theme_rationale: sel,
    text: contiguousRuns(sel).map((r) => r.map((i) => words[i]).join(' ')),
    createdAt: new Date().toISOString(),
  };
}
