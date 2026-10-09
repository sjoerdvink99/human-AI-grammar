// @ts-check
// Process 2: (search_query_1) + (task_histories_1)* + (user_knowledge_1)*
//   -> [model_1 translate] -> (search_task_1) …
//   -> [model_2 match] -> (related_tasks_1)*
//   -> [model_1 select] -> (relevant_knowledge_1)*
//   -> [model_1 generate]~ -> (inferred_interests_1)*
//   -> [tool_1 execute] -> (web_pages_1)* -> [tool_1 extract] -> (item_information_1)* -> [tool_1 compose] -> (results_table_1)
import { callModel } from './model.js';
import { SearchTask, RelevantKnowledge, InferredInterests } from './schemas.js';
import { matchRelatedTasks } from './match.js';
import { executeSearch, extractItems, composeResultsTable } from './tools/web.js';
import { addSession, currentHistories, currentKnowledge, save } from './store.js';

const brief = (/** @type {any[]} */ ks) => ks.map((k) => `- ${k.id} [${k.topic}, conf ${k.confidence}]: ${k.statement}`).join('\n') || '(none)';

/** [model_1 translate]: search_query + task_histories* + user_knowledge* → search_task */
export async function translateQuery(/** @type {string} */ query, /** @type {any[]} */ histories, /** @type {any[]} */ knowledge) {
  const prompt = `Translate the user's search request into a structured search task.

SEARCH QUERY: ${JSON.stringify(query)}

USER KNOWLEDGE:
${brief(knowledge)}

RECENT TASKS: ${JSON.stringify(histories.slice(-5).map((h) => h.task.query))}

Rules: "constraints" holds only requirements stated in the query itself (do not add user preferences there).
"criteria" are 3–6 short attribute names that matter for comparing this kind of item (e.g. "price", "battery life").
"keywords" are 3–8 search-engine keywords for finding concrete items (product pages, listings, reviews).`;
  const task = await callModel({ role: 'model_1', op: 'translate', prompt, schema: SearchTask, input: { query, histories, knowledge } });
  return { ...task, query };
}

/** [model_1 select]: search_task + related_tasks* + user_knowledge* → relevant_knowledge* */
export async function selectRelevantKnowledge(/** @type {any} */ task, /** @type {any[]} */ relatedTasks, /** @type {any[]} */ histories, /** @type {any[]} */ knowledge) {
  if (knowledge.length === 0) return [];
  const related = relatedTasks.map((r) => ({ ...r, task: histories.find((h) => h.id === r.taskId) }));
  const prompt = `SEARCH TASK: ${JSON.stringify(task)}

RELATED PAST TASKS: ${JSON.stringify(related.map((r) => ({ query: r.task?.task.query, interests: r.task?.interests, feedback: r.task?.feedback, similarity: r.similarity })))}

USER KNOWLEDGE:
${brief(knowledge)}

Select the knowledge items that are relevant for personalising THIS search. Use only ids from the list; give a one-line reason each.`;
  const out = await callModel({ role: 'model_1', op: 'select', prompt, schema: RelevantKnowledge, input: { task, relatedTasks, knowledge } });
  const ids = new Set(knowledge.map((k) => k.id));
  return out.relevant.filter((r) => ids.has(r.knowledgeId)).map((r) => ({ ...r, statement: knowledge.find((k) => k.id === r.knowledgeId)?.statement }));
}

/** [model_1 generate]~: search_task + related_tasks* + relevant_knowledge* → inferred_interests* */
export async function generateInterests(/** @type {any} */ task, /** @type {any[]} */ relatedTasks, /** @type {any[]} */ relevantKnowledge, /** @type {any[]} */ histories) {
  const related = relatedTasks.map((r) => histories.find((h) => h.id === r.taskId)).filter(Boolean);
  const prompt = `SEARCH TASK: ${JSON.stringify(task)}

RELEVANT KNOWLEDGE ABOUT THE USER:
${relevantKnowledge.map((r) => `- ${r.statement}`).join('\n') || '(none)'}

RELATED PAST TASKS: ${JSON.stringify(related.map((h) => ({ query: h.task.query, interests: h.interests, feedback: h.feedback })))}

Infer 2–5 interests this user probably has for this specific search that they did not state. Each is a short noun phrase (2–6 words) that can be checked on a web page, e.g. "recycled materials", "under 500 grams". Do not repeat the task's own criteria or constraints.`;
  const out = await callModel({ role: 'model_1', op: 'generate', prompt, schema: InferredInterests, input: { task, relatedTasks, relevantKnowledge } });
  const own = new Set([...task.criteria, ...task.constraints].map((s) => s.toLowerCase()));
  return [...new Set(out.interests.map((s) => s.trim()))].filter((s) => !own.has(s.toLowerCase()));
}

/** Runs process 2 end to end, emitting each representation as it is produced. */
export async function runSearch(/** @type {string} */ query, /** @type {(e: any) => void} */ emit) {
  if (!query.trim()) throw Object.assign(new Error('Empty query'), { status: 400 });
  const session = addSession(query);
  const histories = currentHistories();
  const knowledge = currentKnowledge();
  emit({ step: 'start', id: 'session', data: { sessionId: session.id } });

  emit({ step: 'model_1 translate', status: 'running' });
  session.searchTask = await translateQuery(query, histories, knowledge);
  save();
  emit({ step: 'model_1 translate', id: 'search_task_1', data: session.searchTask });

  emit({ step: 'model_2 match', status: 'running' });
  session.relatedTasks = await matchRelatedTasks(session.searchTask, histories);
  emit({ step: 'model_2 match', id: 'related_tasks_1', data: session.relatedTasks });

  emit({ step: 'model_1 select', status: 'running' });
  session.relevantKnowledge = await selectRelevantKnowledge(session.searchTask, session.relatedTasks, histories, knowledge);
  emit({ step: 'model_1 select', id: 'relevant_knowledge_1', data: session.relevantKnowledge });

  emit({ step: 'model_1 generate', status: 'running' });
  session.interests = await generateInterests(session.searchTask, session.relatedTasks, session.relevantKnowledge, histories);
  save();
  emit({ step: 'model_1 generate', id: 'inferred_interests_1', data: session.interests });

  emit({ step: 'tool_1 execute', status: 'running' });
  const { queries, pages } = await executeSearch(session.searchTask, session.interests);
  emit({ step: 'tool_1 execute', id: 'web_pages_1', data: { queries, pages: pages.map((p) => ({ url: p.url, title: p.title, bytes: p.html.length, error: p.error })) } });

  const items = extractItems(pages, session.searchTask.criteria, session.interests);
  emit({ step: 'tool_1 extract', id: 'item_information_1', data: items });

  session.resultsTable = composeResultsTable(items, session.searchTask.criteria, session.interests);
  save();
  emit({ step: 'tool_1 compose', id: 'results_table_1', data: session.resultsTable });
}
