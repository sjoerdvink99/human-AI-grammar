// Process 1 — Initialize User Knowledge.
import { callModel } from '../llm.js';
import { knowledgeListSchema, validateKnowledgeList } from '../schemas.js';
import { ONBOARDING_SURVEY } from '../survey.js';

/** [human select] happens in the UI; this turns the raw answers into initial_preferences records. */
export function toInitialPreferences(answers) {
  return ONBOARDING_SURVEY.itemQuestions
    .map((q) => ({ questionId: q.id, item: q.item, question: q.question, selected: (answers[q.id]?.selected || []).filter((s) => q.options.includes(s)), other: String(answers[q.id]?.other || '').trim() }))
    .filter((p) => p.selected.length || p.other);
}

/** [model_1 generate]~ task_histories_1 → user_knowledge_1 (generalize item-specific preferences into cross-task knowledge). */
export async function generateInitialKnowledge(taskHistories, goals) {
  const prompt = `The user just completed onboarding. Their common search goals: ${JSON.stringify(goals)}.
For several example items they chose which information they care about. These are stored as task histories:
${JSON.stringify(taskHistories.map((t) => ({ item: t.searchTask.itemType, wanted: t.feedback.wanted, notes: t.feedback.notes })), null, 2)}

Generalize these item-specific choices into 4-10 cross-task preferences ("user_knowledge").
Each preference has:
- content: the information interest, phrased generally (e.g. "wants to see the price up front").
- scope: the kinds of tasks/items it applies to (e.g. "all purchase decisions", "portable electronics", "travel bookings").
- confidence: 0-1, how sure you are given the evidence. A pattern seen across several items deserves high confidence; a generalization from a single item deserves ~0.4-0.6.
Do not invent interests that are not supported by the answers.`;
  const out = await callModel({ role: 'model_1', task: 'p1 generate user_knowledge', prompt, schema: knowledgeListSchema });
  return validateKnowledgeList(out.user_knowledge).map((k) => ({ ...k, origin: 'onboarding' }));
}

export { ONBOARDING_SURVEY };
