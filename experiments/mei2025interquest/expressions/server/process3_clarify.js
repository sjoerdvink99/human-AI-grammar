// @ts-check
// Process 3: (search_task_1) + (user_knowledge_1)*
//   -> [model_1 select] -> (question_candidates_1)*
//   -> [tool_2 evaluate] -> (entropy_scores_1)*
//   -> [tool_2 select] -> (question_target_1)
//   -> [model_1 evaluate]~ -> (question_strategy_1)
//   -> [model_1 generate]~ -> (clarification_question_1)
//   -> [human specify] -> (clarification_answer_1)
//   -> [model_1 modify]~ -> (user_knowledge_2)*
import { callModel } from './model.js';
import { QuestionCandidates, QuestionStrategy } from './schemas.js';
import { scoreCandidates, selectMaxEntropy } from './tools/entropy.js';
import { brief, generateQuestion, updateKnowledge } from './questions.js';
import { currentKnowledge, commitKnowledge, getSession, newId, save } from './store.js';

/** [model_1 select]: search_task + user_knowledge* → question_candidates* (uncertain aspects with value distributions) */
export async function selectQuestionCandidates(/** @type {any} */ task, /** @type {any[]} */ knowledge) {
  const prompt = `SEARCH TASK: ${JSON.stringify(task)}

USER KNOWLEDGE:
${brief(knowledge)}

List 2–5 aspects of the user's preferences that matter for this search but are uncertain given the knowledge above.
For each, give 2–5 mutually exclusive values the preference could take and your probability for each (summing to about 1) based on the knowledge.
Use high-uncertainty (flat) distributions only where the knowledge really does not tell. Set knowledgeId to the related knowledge item id, or null.`;
  const out = await callModel({ role: 'model_1', op: 'select', prompt, schema: QuestionCandidates, input: { task, knowledge } });
  const ids = new Set(knowledge.map((k) => k.id));
  return out.candidates.map((c) => ({ ...c, knowledgeId: c.knowledgeId && ids.has(c.knowledgeId) ? c.knowledgeId : null }));
}

/** [model_1 evaluate]~: user_knowledge* + question_target → question_strategy */
export async function chooseQuestionStrategy(/** @type {any} */ target, /** @type {any[]} */ knowledge) {
  const prompt = `We want to ask the user ONE question to resolve this uncertainty:
${JSON.stringify(target)}

USER KNOWLEDGE:
${brief(knowledge)}

Decide how to ask: the answer format (single_choice, multi_choice, yes_no or open), how to frame it so it is quick and natural to answer, and why.`;
  return callModel({ role: 'model_1', op: 'evaluate', prompt, schema: QuestionStrategy, input: { target, knowledge } });
}

/** Runs process 3 up to the human step; the question is stored on the session. */
export async function runClarification(/** @type {string} */ sessionId, /** @type {(e: any) => void} */ emit) {
  const session = getSession(sessionId);
  if (!session.searchTask) throw Object.assign(new Error('Search task not ready'), { status: 409 });
  const knowledge = currentKnowledge();

  emit({ step: 'model_1 select', status: 'running' });
  const candidates = await selectQuestionCandidates(session.searchTask, knowledge);
  emit({ step: 'model_1 select', id: 'question_candidates_1', data: candidates });

  const scores = scoreCandidates(candidates);
  emit({ step: 'tool_2 evaluate', id: 'entropy_scores_1', data: scores });

  const { target, entropy } = selectMaxEntropy(candidates, scores);
  emit({ step: 'tool_2 select', id: 'question_target_1', data: { ...target, entropy } });

  emit({ step: 'model_1 evaluate', status: 'running' });
  const strategy = await chooseQuestionStrategy(target, knowledge);
  emit({ step: 'model_1 evaluate', id: 'question_strategy_1', data: strategy });

  emit({ step: 'model_1 generate', status: 'running' });
  const question = await generateQuestion(`Write one clarification question for the user.

UNCERTAINTY: ${target.attribute} — possible values: ${target.options.map((o) => o.value).join(' / ')}
STRATEGY: format=${strategy.format}; framing: ${strategy.framing}

Use format "${strategy.format}". For choice formats give 2–6 short options (you may reuse the possible values). Address the user as "you". One sentence.`, { target, strategy });
  const round = { id: newId('q'), kind: 'clarification', createdAt: new Date().toISOString(), candidates, scores, target, strategy, question };
  (session.clarification ??= []).push(round);
  save();
  emit({ step: 'model_1 generate', id: 'clarification_question_1', data: { roundId: round.id, ...question } });
}

/** [human specify] → clarification_answer, then [model_1 modify]~ → user_knowledge_(n+1) */
export async function answerClarification(/** @type {string} */ sessionId, /** @type {string} */ roundId, /** @type {any} */ answer) {
  const session = getSession(sessionId);
  const round = (session.clarification ?? []).find((/** @type {any} */ r) => r.id === roundId);
  if (!round) throw Object.assign(new Error('Unknown question'), { status: 404 });
  if (round.answer) throw Object.assign(new Error('Already answered'), { status: 409 });
  const { knowledge, diff } = await updateKnowledge('modify', currentKnowledge(), round.question, answer, 'clarification');
  round.answer = answer;
  round.diff = diff;
  const version = commitKnowledge(knowledge, `clarification: ${round.question.text}`);
  save();
  return { version, diff, knowledge };
}
