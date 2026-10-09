// Process 3 — Uncertainty-Driven Knowledge Clarification, and
// Process 4 — Cold-Start Preference Exploration. They share search_task, user_knowledge, question_candidates.
import { callModel } from '../llm.js';
import { candidatesSchema, strategySchema, questionSchema, knowledgeUpdateSchema, knowledgeListSchema, keepKnownIds, validateQuestion, validateKnowledgeList } from '../schemas.js';
import { clamp01 } from '../tools/store.js';

export const MIN_APPLICABILITY = 0.2;

const fmtK = (k) => `${k.id}: content="${k.content}" scope="${k.scope}" confidence=${k.confidence}`;

/** [model_1 select] search_task_1 + user_knowledge_1 → question_candidates_1 (applicable preferences, with applicability probability). */
export async function selectQuestionCandidates(searchTask, userKnowledge) {
  if (!userKnowledge.length) return [];
  const prompt = `Current search task: ${JSON.stringify(searchTask)}
Stored user preferences:
${userKnowledge.map(fmtK).join('\n')}

List the preferences that might apply to this task. For each, estimate "applicability": the probability (0-1) that its scope really covers this task.
Use values near 0.5 when it is genuinely unclear whether the preference transfers to this task. Omit preferences that clearly do not apply (applicability < ${MIN_APPLICABILITY}).`;
  const out = await callModel({ role: 'model_1', task: 'p3/4 select question_candidates', prompt, schema: candidatesSchema });
  return keepKnownIds(out.question_candidates, userKnowledge.map((k) => k.id))
    .map((c) => ({ ...c, applicability: clamp01(c.applicability) }))
    .filter((c) => c.applicability >= MIN_APPLICABILITY);
}

/** [model_1 evaluate]~ question_target_1 → question_strategy_1 */
export async function chooseStrategy(target, knowledgeItem, searchTask) {
  const prompt = `We are about to ask the user one clarification question about a stored preference.
Preference: ${fmtK(knowledgeItem)}
Current task: ${JSON.stringify(searchTask)}
Measured uncertainty (bits, 0-1 each): content=${target.entropy.content.toFixed(2)} (from confidence), scope=${target.entropy.scope.toFixed(2)} (applicability to this task = ${target.applicability}).
Decide whether to clarify the preference's CONTENT (what exactly the user wants), its SCOPE (whether/where it applies, including this task), or BOTH. Give a short rationale.`;
  return callModel({ role: 'model_1', task: 'p3 evaluate question_strategy', prompt, schema: strategySchema });
}

/** [model_1 generate]~ user_knowledge_1 + question_target_1 + question_strategy_1 → clarification_question_1 */
export async function generateClarificationQuestion(knowledgeItem, strategy, searchTask) {
  const prompt = `Write one multiple-choice question that clarifies the ${strategy.aspect === 'both' ? 'content AND scope' : strategy.aspect} of this stored preference.
Preference: content="${knowledgeItem.content}" scope="${knowledgeItem.scope}" confidence=${knowledgeItem.confidence}
Current task: ${JSON.stringify(searchTask)}
Strategy rationale: ${strategy.rationale}
- question: addressed to the user, one sentence.
- explanation: one or two sentences telling the user why you are asking (what you currently believe and what is uncertain).
- options: 3-5 mutually exclusive answers covering the plausible cases. Do not include an "other" option; the user can add free-text details separately.`;
  return callModel({ role: 'model_1', task: 'p3 generate clarification_question', prompt, schema: questionSchema, validate: validateQuestion });
}

/** [model_1 generate]~ search_task_1 + question_candidates_1 (+ user_knowledge_1) → exploratory_question_1 */
export async function generateExploratoryQuestion(searchTask, candidates, userKnowledge) {
  const prompt = `There is little stored knowledge about what this user cares about for the current task, so ask an exploratory question to discover preferences they have not expressed yet.
Current task: ${JSON.stringify(searchTask)}
Possibly applicable known preferences: ${JSON.stringify(candidates.map((c) => userKnowledge.find((k) => k.id === c.knowledgeId)?.content))}
All known preferences (do not ask about these again): ${JSON.stringify(userKnowledge.map((k) => k.content))}
- question: one open multiple-choice question about which information matters most to them for this kind of task.
- explanation: why you are asking.
- options: 3-5 distinct information aspects that are typical for this task and not already known.`;
  return callModel({ role: 'model_1', task: 'p4 generate exploratory_question', prompt, schema: questionSchema, validate: validateQuestion });
}

/** [model_1 modify]~ user_knowledge_1 + clarification_answer_1 → user_knowledge_2 */
export async function refineKnowledge(userKnowledge, knowledgeItem, question, answer, strategy, searchTask) {
  const prompt = `Refine a stored user preference using the user's answer to a clarification question.
Preference: ${fmtK(knowledgeItem)}
Clarified aspect: ${strategy.aspect}
Current task: ${JSON.stringify(searchTask)}
Question: ${question.question}
Options: ${JSON.stringify(question.options)}
User chose: ${JSON.stringify(answer.selected)}
User's extra details: ${JSON.stringify(answer.details || '')}

Return the updated preference(s) in "updated", using id "${knowledgeItem.id}" for the refined preference. Adjust content and/or scope to reflect the answer and raise confidence (typically to 0.8-0.95) because the user confirmed it directly. If the answer shows the preference is wrong, lower confidence instead. If the extra details express a clearly separate preference, add it with id "new".`;
  const out = await callModel({ role: 'model_1', task: 'p3 modify user_knowledge', prompt, schema: knowledgeUpdateSchema });
  return mergeUpdates(userKnowledge, out.updated, 'clarified by user');
}

/** [model_1 expand]~ user_knowledge_1 + exploratory_answer_1 → user_knowledge_2 */
export async function expandKnowledge(userKnowledge, question, answer, searchTask) {
  const prompt = `Extend the user model with previously unexpressed preferences, based on the user's answer to an exploratory question.
Current task: ${JSON.stringify(searchTask)}
Question: ${question.question}
Options: ${JSON.stringify(question.options)}
User chose: ${JSON.stringify(answer.selected)}
User's extra details: ${JSON.stringify(answer.details || '')}
Existing preferences (do not repeat): ${JSON.stringify(userKnowledge.map((k) => k.content))}

Return 1-3 new preferences in "user_knowledge". Scope should be as general as the evidence allows (start with the current item type unless the answer suggests broader). Confidence 0.7-0.9 for things the user explicitly chose.`;
  const out = await callModel({ role: 'model_1', task: 'p4 expand user_knowledge', prompt, schema: knowledgeListSchema });
  const added = validateKnowledgeList(out.user_knowledge).map((k) => ({ ...k, origin: 'exploratory question' }));
  return [...userKnowledge, ...added];
}

export function mergeUpdates(userKnowledge, updates, origin) {
  const valid = validateKnowledgeList(updates); // keeps each update's id
  const byId = new Map(valid.filter((u) => u.id && u.id !== 'new').map((u) => [u.id, u]));
  const merged = userKnowledge.map((k) => (byId.has(k.id) ? { ...k, ...pick(byId.get(k.id)), origin: k.origin, change: byId.get(k.id).change } : k));
  const added = valid.filter((u) => !u.id || u.id === 'new' || !userKnowledge.some((k) => k.id === u.id)).map((u) => ({ ...pick(u), origin }));
  return [...merged, ...added];
}
const pick = (u) => ({ content: u.content, scope: u.scope, confidence: u.confidence });
