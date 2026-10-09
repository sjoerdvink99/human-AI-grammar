// @ts-check
// [model_2 match] — used by process 2 and process 5. A separate model role (MODEL_ROLES.model_2).
import { callModel } from './model.js';
import { RelatedTasks } from './schemas.js';

/**
 * search_task + task_histories* → related_tasks* (selection into task_histories)
 * @param {any} target the task to match against (a SearchTask)
 * @param {any[]} histories
 * @param {string[]} [excludeIds] history ids that must not be matched (e.g. the target itself)
 */
export async function matchRelatedTasks(target, histories, excludeIds = []) {
  const pool = histories.filter((h) => !excludeIds.includes(h.id));
  if (pool.length === 0) return [];
  const prompt = `TARGET TASK:
${JSON.stringify(target)}

PAST TASKS (id, query, item type, picked interests or feedback):
${pool.map((h) => `- ${h.id}: ${JSON.stringify({ query: h.task.query, itemType: h.task.itemType, domain: h.task.domain, interests: h.interests, feedback: h.feedback ? { overall: h.feedback.overall, comment: h.feedback.comment } : undefined })}`).join('\n')}

Return the past tasks that tell us something useful about what the user would want for the target task, with a similarity between 0 and 1 and a one-line reason. Only include tasks with similarity >= 0.3, at most 5, most similar first. Use only ids from the list.`;
  const out = await callModel({ role: 'model_2', op: 'match', prompt, schema: RelatedTasks, input: { target, pool } });
  const ids = new Set(pool.map((h) => h.id));
  return out.related.filter((r) => ids.has(r.taskId) && r.similarity >= 0.3).sort((a, b) => b.similarity - a.similarity).slice(0, 5);
}
