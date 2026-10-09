// @ts-check
// Process 4: (search_task_1) + (user_knowledge_1)*
//   -> [model_1 select] -> (question_candidates_1)*
//   -> [model_1 generate]~ -> (exploratory_question_1)
//   -> [human specify] -> (exploratory_answer_1)
//   -> [model_1 expand]~ -> (user_knowledge_2)*
import { callModel } from './model.js';
import { QuestionCandidates } from './schemas.js';
import { brief, generateQuestion, updateKnowledge } from './questions.js';
import { currentKnowledge, commitKnowledge, getSession, newId, save } from './store.js';

/** [model_1 select]: search_task + user_knowledge* → question_candidates* (areas the knowledge does not cover yet) */
export async function selectExplorationCandidates(/** @type {any} */ task, /** @type {any[]} */ knowledge) {
  const prompt = `SEARCH TASK: ${JSON.stringify(task)}

USER KNOWLEDGE:
${brief(knowledge)}

List 2–4 aspects of the user that the knowledge above does NOT cover at all, that would be useful for this search and for similar future searches
(e.g. usage context, who it is for, past disappointments). For each, list 2–5 plausible values with rough probabilities. knowledgeId is null for uncovered areas.`;
  const out = await callModel({ role: 'model_1', op: 'select', prompt, schema: QuestionCandidates, input: { task, knowledge, mode: 'explore' } });
  return out.candidates.map((c) => ({ ...c, knowledgeId: null }));
}

/** Runs process 4 up to the human step. */
export async function runExploration(/** @type {string} */ sessionId, /** @type {(e: any) => void} */ emit) {
  const session = getSession(sessionId);
  if (!session.searchTask) throw Object.assign(new Error('Search task not ready'), { status: 409 });
  const knowledge = currentKnowledge();

  emit({ step: 'model_1 select', status: 'running' });
  const candidates = await selectExplorationCandidates(session.searchTask, knowledge);
  emit({ step: 'model_1 select', id: 'question_candidates_1', data: candidates });

  emit({ step: 'model_1 generate', status: 'running' });
  const asked = (session.exploration ?? []).map((/** @type {any} */ r) => r.question.text);
  const question = await generateQuestion(`Write one open, friendly exploratory question that helps us learn something new about the user, choosing the most useful of these uncovered areas:
${candidates.map((c) => `- ${c.attribute} (e.g. ${c.options.map((o) => o.value).join(', ')})`).join('\n')}

SEARCH TASK: ${session.searchTask.query}
Already asked (do not repeat): ${JSON.stringify(asked)}
Prefer format "open" or "multi_choice" (with 3–6 options). Address the user as "you". One or two sentences.`, { candidates });
  const round = { id: newId('q'), kind: 'exploration', createdAt: new Date().toISOString(), candidates, question };
  (session.exploration ??= []).push(round);
  save();
  emit({ step: 'model_1 generate', id: 'exploratory_question_1', data: { roundId: round.id, ...question } });
}

/** [human specify] → exploratory_answer, then [model_1 expand]~ → user_knowledge_(n+1) */
export async function answerExploration(/** @type {string} */ sessionId, /** @type {string} */ roundId, /** @type {any} */ answer) {
  const session = getSession(sessionId);
  const round = (session.exploration ?? []).find((/** @type {any} */ r) => r.id === roundId);
  if (!round) throw Object.assign(new Error('Unknown question'), { status: 404 });
  if (round.answer) throw Object.assign(new Error('Already answered'), { status: 409 });
  const { knowledge, diff } = await updateKnowledge('expand', currentKnowledge(), round.question, answer, 'exploration');
  round.answer = answer;
  round.diff = diff;
  const version = commitKnowledge(knowledge, `exploration: ${round.question.text}`);
  save();
  return { version, diff, knowledge };
}
