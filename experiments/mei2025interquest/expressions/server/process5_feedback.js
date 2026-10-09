// @ts-check
// Process 5: (results_table_1) + (search_task_1) + (inferred_interests_1)* + (task_histories_1)* + (user_knowledge_2)*
//   -> [human evaluate] -> (search_feedback_1)
//   -> [tool_3 compose] -> (task_histories_2)*
//   -> [model_2 match] -> (related_tasks_2)*
//   -> [model_1 modify]~ -> (user_knowledge_3)*
//   -> [model_1 generate]~ -> (knowledge_proposals_1)*
//   -> [model_1 evaluate]~ -> (proposal_confidences_1)*
//   -> [tool_3 select] -> (adopted_knowledge_1)*
//   -> [tool_3 compose] -> (user_knowledge_4)*
import { callModel } from './model.js';
import { KnowledgeUpdate, KnowledgeProposals, ProposalConfidences, SearchFeedback, TOPICS } from './schemas.js';
import { matchRelatedTasks } from './match.js';
import { appendTaskHistory, applyKnowledgeUpdate, selectConfident, mergeKnowledge, ADOPTION_THRESHOLD } from './tools/memory.js';
import { brief } from './questions.js';
import { currentHistories, currentKnowledge, commitHistories, commitKnowledge, getSession, save } from './store.js';

const summarizeTasks = (/** @type {any[]} */ hs) => JSON.stringify(hs.map((h) => ({ id: h.id, query: h.task.query, interests: h.interests, feedback: h.feedback })));

/** [model_1 modify]~: task_histories_2* + user_knowledge_2* + related_tasks_2* → user_knowledge_3* */
export async function reviseKnowledgeFromFeedback(/** @type {any} */ entry, /** @type {any[]} */ related, /** @type {any[]} */ knowledge) {
  const prompt = `The user just rated the results of a search.

THIS TASK WITH FEEDBACK: ${summarizeTasks([entry])}
(feedback.overall is 1–5; "rated" lists items the user marked up or down)

RELATED PAST TASKS: ${summarizeTasks(related)}

USER KNOWLEDGE:
${brief(knowledge)}

Revise existing knowledge items that this feedback confirms (raise confidence), contradicts (lower confidence or rewrite) or refutes (remove).
Put changed items in "updated" with their id. Leave "added" empty — new facts are proposed in a later step.
Topics: ${TOPICS.join(', ')}.`;
  const update = await callModel({ role: 'model_1', op: 'modify', prompt, schema: KnowledgeUpdate, input: { entry, related, knowledge } });
  return applyKnowledgeUpdate(knowledge, { ...update, added: [] }, 'feedback');
}

/** [model_1 generate]~: task_histories_2* + user_knowledge_3* + related_tasks_2* → knowledge_proposals* */
export async function proposeKnowledge(/** @type {any} */ entry, /** @type {any[]} */ related, /** @type {any[]} */ knowledge) {
  const prompt = `THIS TASK WITH FEEDBACK: ${summarizeTasks([entry])}
RELATED PAST TASKS: ${summarizeTasks(related)}

CURRENT USER KNOWLEDGE:
${brief(knowledge)}

Propose 0–5 NEW knowledge items (not already covered above) that generalise from this feedback and the pattern across related tasks.
Each is a short third-person statement with a topic (${TOPICS.join(', ')}) and your own confidence.`;
  const out = await callModel({ role: 'model_1', op: 'generate', prompt, schema: KnowledgeProposals, input: { entry, related, knowledge } });
  return out.proposals;
}

/** [model_1 evaluate]~: knowledge_proposals* (+ histories, knowledge) → proposal_confidences* */
export async function scoreProposals(/** @type {any[]} */ proposals, /** @type {any} */ entry, /** @type {any[]} */ related, /** @type {any[]} */ knowledge) {
  if (proposals.length === 0) return [];
  const prompt = `Critically assess each proposed knowledge item about the user. Score how well the evidence supports it (0 = unsupported or contradicted, 1 = directly stated by the user, ~0.5 = plausible guess from one task).

EVIDENCE — THIS TASK: ${summarizeTasks([entry])}
EVIDENCE — RELATED TASKS: ${summarizeTasks(related)}
EXISTING KNOWLEDGE:
${brief(knowledge)}

PROPOSALS:
${proposals.map((p, i) => `${i}. [${p.topic}] ${p.statement}`).join('\n')}

Return one entry per proposal index with a short reason.`;
  const out = await callModel({ role: 'model_1', op: 'evaluate', prompt, schema: ProposalConfidences, input: { proposals, entry, related, knowledge } });
  return out.confidences.filter((c) => c.index < proposals.length);
}

/** Runs process 5 end to end. */
export async function runFeedback(/** @type {string} */ sessionId, /** @type {unknown} */ rawFeedback, /** @type {(e: any) => void} */ emit) {
  const session = getSession(sessionId);
  if (!session.resultsTable) throw Object.assign(new Error('No results to evaluate yet'), { status: 409 });
  if (session.feedback) throw Object.assign(new Error('Feedback already submitted for this search'), { status: 409 });
  const parsed = SearchFeedback.safeParse(rawFeedback);
  if (!parsed.success) throw Object.assign(new Error(parsed.error.message), { status: 400 });
  const feedback = parsed.data;
  session.feedback = feedback;
  save();
  emit({ step: 'human evaluate', id: 'search_feedback_1', data: feedback });

  const { histories, entry } = appendTaskHistory(currentHistories(), session.searchTask, session.interests ?? [], feedback, session.resultsTable);
  commitHistories(histories, `search: ${session.query}`);
  emit({ step: 'tool_3 compose', id: 'task_histories_2', data: entry });

  emit({ step: 'model_2 match', status: 'running' });
  const relatedSel = await matchRelatedTasks(entry.task, histories, [entry.id]);
  const related = relatedSel.map((r) => histories.find((h) => h.id === r.taskId)).filter(Boolean);
  emit({ step: 'model_2 match', id: 'related_tasks_2', data: relatedSel });

  emit({ step: 'model_1 modify', status: 'running' });
  const k3 = await reviseKnowledgeFromFeedback(entry, related, currentKnowledge());
  commitKnowledge(k3.knowledge, `feedback revision: ${session.query}`);
  emit({ step: 'model_1 modify', id: 'user_knowledge_3', data: k3.diff });

  emit({ step: 'model_1 generate', status: 'running' });
  const proposals = await proposeKnowledge(entry, related, k3.knowledge);
  emit({ step: 'model_1 generate', id: 'knowledge_proposals_1', data: proposals });

  emit({ step: 'model_1 evaluate', status: 'running' });
  const confidences = await scoreProposals(proposals, entry, related, k3.knowledge);
  emit({ step: 'model_1 evaluate', id: 'proposal_confidences_1', data: confidences });

  const adopted = selectConfident(proposals, confidences);
  emit({ step: 'tool_3 select', id: 'adopted_knowledge_1', data: { threshold: ADOPTION_THRESHOLD, adopted } });

  const merged = mergeKnowledge(k3.knowledge, adopted);
  if (merged.added.length) commitKnowledge(merged.knowledge, `adopted proposals: ${session.query}`);
  session.feedbackResult = { diff: k3.diff, proposals, confidences, adopted: merged.added.map((a) => a.id) };
  save();
  emit({ step: 'tool_3 compose', id: 'user_knowledge_4', data: { added: merged.added } });
}
