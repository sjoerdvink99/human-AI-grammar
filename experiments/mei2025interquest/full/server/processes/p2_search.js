// Process 2 — Personalized Conversational Search (model_1 steps).
import { callModel } from '../llm.js';
import { searchTaskSchema, relevantKnowledgeSchema, interestsSchema, keepKnownIds, validateInterests } from '../schemas.js';
import { taskText } from './match.js';

/** [model_1 translate] search_query_1 → search_task_1 */
export async function translateQuery(searchQuery) {
  const prompt = `Parse this natural-language search request into a structured search task.
Request: """${searchQuery}"""
- itemType: the kind of item the user is looking for.
- goal: what they want to achieve.
- constraints: explicit constraints only (budget, location, size, ...).
- searchQueries: 1-3 concise web search engine queries that would find pages comparing or describing candidate items.`;
  const t = await callModel({ role: 'model_1', task: 'p2 translate search_task', prompt, schema: searchTaskSchema });
  return { ...t, searchQueries: t.searchQueries.map((q) => q.trim()).filter(Boolean).slice(0, 3) };
}

/** [model_1 select] search_task_1 + user_knowledge_1 → relevant_knowledge_1 */
export async function selectRelevantKnowledge(searchTask, userKnowledge) {
  if (!userKnowledge.length) return [];
  const prompt = `Current search task: ${JSON.stringify(searchTask)}
Stored cross-task preferences of the user:
${userKnowledge.map((k) => `${k.id}: content="${k.content}" scope="${k.scope}" confidence=${k.confidence}`).join('\n')}

Select the preferences whose scope applies to the current task. Give a one-sentence reason for each. Return an empty list if none apply.`;
  const out = await callModel({ role: 'model_1', task: 'p2 select relevant_knowledge', prompt, schema: relevantKnowledgeSchema });
  return keepKnownIds(out.relevant, userKnowledge.map((k) => k.id));
}

/** [model_1 generate]~ search_task_1 + related_tasks_1 + relevant_knowledge_1 → inferred_interests_1 */
export async function inferInterests(searchTask, relatedTasks, relevantKnowledge, taskHistories, userKnowledge) {
  const hist = new Map(taskHistories.map((t) => [t.id, t]));
  const know = new Map(userKnowledge.map((k) => [k.id, k]));
  const related = relatedTasks.map((r) => hist.get(r.taskId)).filter(Boolean)
    .map((t) => `- ${taskText(t)}${t.feedback ? ` | wanted: ${(t.feedback.wanted || []).join(', ')} | unwanted: ${(t.feedback.unwanted || []).join(', ')}${t.feedback.notes ? ` | notes: ${t.feedback.notes}` : ''}` : ''}`);
  const relevant = relevantKnowledge.map((r) => know.get(r.knowledgeId)).filter(Boolean)
    .map((k) => `- ${k.content} (scope: ${k.scope}, confidence ${k.confidence})`);
  const prompt = `Infer the information aspects this user most likely cares about for the current search, including implicit ones they did not state.
Search task: ${JSON.stringify(searchTask)}
Applicable user preferences:
${relevant.join('\n') || '(none)'}
Similar past tasks and the user's feedback on them:
${related.join('\n') || '(none)'}

Return 4-8 inferred_interests. Each is a short noun phrase (2-5 words) usable as a column header when comparing items, e.g. "Battery life", "Price", "Weight". Order by importance. Avoid aspects the user marked unwanted in similar tasks.`;
  const out = await callModel({ role: 'model_1', task: 'p2 generate inferred_interests', prompt, schema: interestsSchema, validate: (o) => validateInterests(o.inferred_interests) });
  return out;
}
