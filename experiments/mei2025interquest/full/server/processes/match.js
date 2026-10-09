// [model_2 match] — similarity matching between the current task and stored task histories.
import { callModel } from '../llm.js';
import { similaritySchema } from '../schemas.js';
import { clamp01 } from '../tools/store.js';

export const MATCH = { threshold: 0.5, topK: 5 };

export const taskText = (t) =>
  `${t.searchTask?.itemType || ''} — ${t.query || ''} — goal: ${t.searchTask?.goal || ''} — interests: ${(t.inferredInterests || []).join(', ')}`;

/** Returns related_tasks: [{taskId, similarity}] above threshold, best first. */
export async function matchRelatedTasks(queryText, taskHistories, excludeId) {
  const pool = taskHistories.filter((t) => t.id !== excludeId);
  if (!pool.length) return [];
  const prompt = `Query text:\n${queryText}\n\nCandidates:\n${pool.map((t) => `${t.id}: ${taskText(t)}`).join('\n')}\n\nReturn one similarity per candidate id.`;
  const out = await callModel({ role: 'model_2', task: 'match related_tasks', prompt, schema: similaritySchema });
  const ids = new Set(pool.map((t) => t.id));
  return out.scores
    .filter((s) => ids.has(s.id))
    .map((s) => ({ taskId: s.id, similarity: clamp01(s.similarity) }))
    .filter((s) => s.similarity >= MATCH.threshold)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, MATCH.topK);
}
