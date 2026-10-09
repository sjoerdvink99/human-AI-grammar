// One function per model operation in the design. Each prompt is built only from
// the representations in the state preceding that operation.
import { callModel } from './model.js';
import {
  SCHEMAS, QUALITY_CRITERIA, validateQuestionnaire, validateQuestionnaireShape, validateContext,
  normalizeQuestion, newQuestionId, dedupe,
} from './schemas.js';
import { formatContext, formatQuestionnaire, formatQuestion } from './tools.js';

const SURVEY_EXPERT = 'You are an expert survey methodologist who helps researchers design high-quality questionnaires. Respond only with the requested JSON.';

function findQuestion(qn, id) {
  const q = qn.questions.find((x) => x.id === id);
  if (!q) throw new Error(`Unknown question ${id}`);
  return q;
}

// ---- Process 1: [model_2 generate]~ project_context -> context_suggestions* ----
export async function suggestContext({ projectContext }) {
  const ctx = validateContext(projectContext);
  const out = await callModel({
    role: 'model_2',
    system: SURVEY_EXPERT,
    prompt: `A researcher is describing the context of a survey project. Review the context below and give 3-6 short, concrete suggestions for what to add or clarify so a good questionnaire can be designed (e.g. missing population details, vague objectives, unstated constraints). Each suggestion is one sentence and names the field it concerns.\n\n${formatContext(ctx)}`,
    schema: SCHEMAS.contextSuggestions,
  });
  const suggestions = dedupe((out.suggestions || []).map((s) => String(s).trim()).filter(Boolean)).slice(0, 8);
  if (!suggestions.length) throw new Error('No suggestions returned');
  return { contextSuggestions: suggestions };
}

// ---- Process 2: [model_1 generate]~ draft_prompt -> questionnaire ----
export async function generateQuestionnaire({ draftPrompt }) {
  if (!draftPrompt || typeof draftPrompt !== 'string') throw new Error('draftPrompt required');
  const out = await callModel({ role: 'model_1', system: SURVEY_EXPERT, prompt: draftPrompt, schema: SCHEMAS.questionnaire });
  return { questionnaire: validateQuestionnaire(out) };
}

// ---- Processes 4 & 5: [model_2 generate]~ (questionnaire + project_context + target [+ request]) -> rewordings* ----
export async function rewordOptions({ questionnaire, projectContext, target, request }) {
  validateQuestionnaireShape(questionnaire);
  const q = findQuestion(questionnaire, target.questionId);
  const isOption = target.part === 'option';
  const current = isOption ? q.options[target.optionIndex] : q.text;
  if (current == null) throw new Error('Invalid reword target');
  const what = isOption
    ? `answer option "${current}" of question ${q.id} ("${q.text}")`
    : `the wording of question ${q.id}: "${current}"`;
  const req = request && request.trim()
    ? `\nThe researcher's request for this rewording: "${request.trim()}". Every alternative must follow this request.`
    : '\nKeep the meaning, but improve clarity, neutrality and readability for the target population.';
  const out = await callModel({
    role: 'model_2',
    system: SURVEY_EXPERT,
    prompt: `Project context:\n${formatContext(projectContext)}\n\nQuestionnaire:\n${formatQuestionnaire(questionnaire)}\n\nPropose 4 alternative phrasings for ${what}.${req}\nReturn only the replacement text for each alternative (no numbering, no quotes).`,
    schema: SCHEMAS.rewordings,
  });
  const list = dedupe((out.rewordings || []).map((s) => String(s).trim().replace(/^["“]|["”]$/g, '')).filter((s) => s && s !== current)).slice(0, 6);
  if (!list.length) throw new Error('No rewordings returned');
  return { rewordings: list };
}

// ---- Process 6: [model_2 evaluate]~ then [model_2 modify]~ ----
export async function checkQuality({ questionnaire, target }) {
  validateQuestionnaireShape(questionnaire);
  const q = findQuestion(questionnaire, target.questionId);
  const criteria = QUALITY_CRITERIA.map((c) => `- ${c.id}: ${c.label}`).join('\n');
  const out = await callModel({
    role: 'model_2',
    system: SURVEY_EXPERT,
    prompt: `Questionnaire (for context):\n${formatQuestionnaire(questionnaire)}\n\nEvaluate this question against every criterion below. For each criterion say whether it passes, a severity (none if passed, otherwise minor or major), and a rationale.\n\nQuestion:\n${formatQuestion(q)}\n\nCriteria:\n${criteria}`,
    schema: SCHEMAS.qualityChecks,
  });
  // Enforce: exactly one check per known criterion.
  const byId = new Map((out.checks || []).map((c) => [c.criterion, c]));
  const checks = QUALITY_CRITERIA.map((c) => {
    const r = byId.get(c.id);
    const passed = r ? Boolean(r.passed) : true;
    return { criterion: c.id, label: c.label, passed, severity: passed ? 'none' : (r?.severity === 'major' ? 'major' : 'minor') };
  });
  const rawRationales = QUALITY_CRITERIA
    .filter((c) => !checks.find((k) => k.criterion === c.id).passed)
    .map((c) => ({ criterion: c.id, rationale: String(byId.get(c.id)?.rationale || '').trim() }));
  const qualityChecks = { questionId: q.id, checks, summary: String(out.summary || '').trim() };

  let rationales = [];
  if (rawRationales.length) rationales = await refineRationales({ question: q, qualityChecks, rawRationales });
  return { qualityChecks, rawRationales, rationales };
}

export async function refineRationales({ question, qualityChecks, rawRationales }) {
  const out = await callModel({
    role: 'model_2',
    system: SURVEY_EXPERT,
    prompt: `Rewrite each rationale below so a researcher without methodology training understands it: at most two sentences, quote the problematic words from the question, and end with a concrete fix.\n\nQuestion:\n${formatQuestion(question)}\n\nCheck summary: ${qualityChecks.summary}\n\nRationales:\n${rawRationales.map((r) => `- ${r.criterion}: ${r.rationale}`).join('\n')}`,
    schema: SCHEMAS.rationales,
  });
  const byId = new Map((out.rationales || []).map((r) => [r.criterion, String(r.rationale || '').trim()]));
  return rawRationales.map((r) => ({ criterion: r.criterion, rationale: byId.get(r.criterion) || r.rationale }));
}

// ---- Process 7: [model_1 generate]~ (questionnaire + check_target + quality_checks + rationales) -> check_rewordings* ----
export async function fixFromChecks({ questionnaire, target, qualityChecks, rationales }) {
  validateQuestionnaireShape(questionnaire);
  const q = findQuestion(questionnaire, target.questionId);
  const failed = qualityChecks.checks.filter((c) => !c.passed).map((c) => c.criterion);
  const out = await callModel({
    role: 'model_1',
    system: SURVEY_EXPERT,
    prompt: `Questionnaire:\n${formatQuestionnaire(questionnaire)}\n\nQuestion to fix:\n${formatQuestion(q)}\n\nQuality problems found:\n${rationales.map((r) => `- ${r.criterion}: ${r.rationale}`).join('\n') || qualityChecks.summary}\n\nWrite 3 revised versions of this question that fix these problems. You may change the question type and options if needed. For each, list which criteria it addresses (from: ${failed.join(', ') || 'none'}) and briefly explain the change.`,
    schema: SCHEMAS.checkRewordings,
  });
  const list = (out.rewordings || []).map((r) => {
    const nq = normalizeQuestion(r, q.id);
    if (!nq) return null;
    return { ...nq, addresses: (r.addresses || []).filter((a) => failed.includes(a)), explanation: String(r.explanation || '').trim() };
  }).filter(Boolean);
  if (!list.length) throw new Error('No valid revised questions returned');
  return { checkRewordings: list };
}

// ---- Process 8: [model_1 generate]~ topics*, [model_1 assign] topic_assignments* ----
export async function generateTopics({ projectContext, questionnaire }) {
  validateQuestionnaireShape(questionnaire);
  const out = await callModel({
    role: 'model_1',
    system: SURVEY_EXPERT,
    prompt: `Project context:\n${formatContext(projectContext)}\n\nQuestionnaire:\n${formatQuestionnaire(questionnaire)}\n\nList 4-8 topics this survey should cover to answer the research objective and questions. Include topics the context calls for even if no question covers them yet. Each topic is a short label of 1-4 words.`,
    schema: SCHEMAS.topics,
  });
  const topics = dedupe((out.topics || []).map((t) => String(t).trim()).filter(Boolean)).slice(0, 10);
  if (!topics.length) throw new Error('No topics returned');
  return { topics };
}

export async function assignTopics({ questionnaire, topics }) {
  validateQuestionnaireShape(questionnaire);
  if (!Array.isArray(topics) || !topics.length) throw new Error('topics required');
  const out = await callModel({
    role: 'model_1',
    system: SURVEY_EXPERT,
    prompt: `Topics:\n${topics.map((t) => `- ${t}`).join('\n')}\n\nQuestionnaire:\n${formatQuestionnaire(questionnaire)}\n\nAssign every question (by its id) to the topic(s) it measures. Use only the exact topic labels above. A question may have one or two topics, or none if it fits no topic.`,
    schema: SCHEMAS.topicAssignments,
  });
  const ids = new Set(questionnaire.questions.map((q) => q.id));
  const topicSet = new Set(topics);
  const byId = new Map();
  for (const a of out.assignments || []) {
    if (!ids.has(a.questionId)) continue;
    byId.set(a.questionId, dedupe((a.topics || []).filter((t) => topicSet.has(t))));
  }
  const topicAssignments = questionnaire.questions.map((q) => ({ questionId: q.id, topics: byId.get(q.id) || [] }));
  return { topicAssignments };
}

// ---- Process 10: [model_1 generate]~ addition_suggestions* ----
export async function suggestAdditions({ projectContext, questionnaire, topicAssignments, topic }) {
  validateQuestionnaireShape(questionnaire);
  const covering = topicAssignments.filter((a) => a.topics.includes(topic)).map((a) => a.questionId);
  const out = await callModel({
    role: 'model_1',
    system: SURVEY_EXPERT,
    prompt: `Project context:\n${formatContext(projectContext)}\n\nQuestionnaire:\n${formatQuestionnaire(questionnaire)}\n\nQuestions currently covering the topic "${topic}": ${covering.join(', ') || 'none'}.\n\nPropose 3 new questions for the topic "${topic}" that fill gaps and do not duplicate existing questions. Give each a one-sentence rationale.`,
    schema: SCHEMAS.additionSuggestions,
  });
  const list = (out.suggestions || []).map((s) => {
    const q = normalizeQuestion(s, newQuestionId());
    return q ? { ...q, rationale: String(s.rationale || '').trim() } : null;
  }).filter(Boolean);
  if (!list.length) throw new Error('No valid question suggestions returned');
  return { additionSuggestions: list };
}

// ---- Process 11: [model_1 evaluate]~ deletion_suggestions* ----
export async function suggestDeletions({ projectContext, questionnaire, topicAssignments, topic }) {
  validateQuestionnaireShape(questionnaire);
  const covering = topicAssignments.filter((a) => a.topics.includes(topic)).map((a) => a.questionId);
  if (!covering.length) return { deletionSuggestions: [] };
  const out = await callModel({
    role: 'model_1',
    system: SURVEY_EXPERT,
    prompt: `Project context:\n${formatContext(projectContext)}\n\nQuestionnaire:\n${formatQuestionnaire(questionnaire)}\n\nThe topic "${topic}" is covered by questions: ${covering.join(', ')}.\n\nWhich of these questions could be removed to shorten the survey without losing information needed for the research objective (redundant, off-objective, or low value)? Only suggest questions from that list, by id, each with a one-sentence reason. Return an empty list if none should be removed.`,
    schema: SCHEMAS.deletionSuggestions,
  });
  const allowed = new Set(covering);
  const seen = new Set();
  const list = (out.suggestions || []).filter((s) => allowed.has(s.questionId) && !seen.has(s.questionId) && seen.add(s.questionId))
    .map((s) => ({ questionId: s.questionId, reason: String(s.reason || '').trim() }));
  return { deletionSuggestions: list };
}

export const OPERATIONS = {
  suggestContext, generateQuestionnaire, rewordOptions, checkQuality, fixFromChecks,
  generateTopics, assignTopics, suggestAdditions, suggestDeletions,
};
