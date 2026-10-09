// @ts-check
// tool_3 — deterministic memory management: compose histories, select and merge knowledge.
import { newId } from '../store.js';

/**
 * Process 1 · [tool_3 compose]: initial_preferences_1* → task_histories_1*
 * Each surveyed topic becomes one seed history entry, so later matching has something to compare against.
 * @param {{questionId: string, question: string, topic: string, value: string}[]} prefs
 */
export function composeInitialHistories(prefs) {
  /** @type {Map<string, typeof prefs>} */
  const byQ = new Map();
  for (const p of prefs) byQ.set(p.questionId, [...(byQ.get(p.questionId) ?? []), p]);
  const now = new Date().toISOString();
  return [...byQ.values()].map((group) => ({
    id: newId('task'),
    createdAt: now,
    source: /** @type {const} */ ('onboarding'),
    task: { query: group[0].question, domain: 'onboarding', criteria: [group[0].topic] },
    interests: group.map((p) => p.value),
  }));
}

/**
 * Process 5 · first [tool_3 compose]: task_histories_1* + search_task + inferred_interests + search_feedback → task_histories_2*
 * @param {any[]} histories @param {any} searchTask @param {string[]} interests @param {any} feedback @param {any} resultsTable
 */
export function appendTaskHistory(histories, searchTask, interests, feedback, resultsTable) {
  const rowsById = Object.fromEntries((resultsTable?.rows ?? []).map((/** @type {any} */ r) => [r.id, r]));
  const rated = Object.entries(feedback.itemRatings ?? {}).map(([rowId, verdict]) => ({
    verdict,
    title: rowsById[rowId]?.title ?? rowId,
    site: rowsById[rowId]?.site,
    price: rowsById[rowId]?.price,
  }));
  const entry = {
    id: newId('task'),
    createdAt: new Date().toISOString(),
    source: /** @type {const} */ ('search'),
    task: searchTask,
    interests,
    feedback: { overall: feedback.overall, comment: feedback.comment, rated },
  };
  return { histories: [...histories, entry], entry };
}

export const ADOPTION_THRESHOLD = 0.7;

/**
 * Process 5 · [tool_3 select]: knowledge_proposals* + proposal_confidences* → adopted_knowledge*
 * @param {any[]} proposals @param {{index: number, confidence: number}[]} confidences
 */
export function selectConfident(proposals, confidences, threshold = ADOPTION_THRESHOLD) {
  return confidences
    .filter((c) => c.confidence >= threshold && proposals[c.index])
    .map((c) => ({ ...proposals[c.index], confidence: c.confidence }));
}

/**
 * Process 5 · last [tool_3 compose]: user_knowledge_3* + adopted_knowledge_1* → user_knowledge_4*
 * Skips proposals whose statement already exists (case-insensitive).
 * @param {any[]} knowledge @param {any[]} adopted
 */
export function mergeKnowledge(knowledge, adopted) {
  const seen = new Set(knowledge.map((k) => normalize(k.statement)));
  const now = new Date().toISOString();
  const added = [];
  for (const a of adopted) {
    if (seen.has(normalize(a.statement))) continue;
    seen.add(normalize(a.statement));
    added.push({ id: newId('k'), statement: a.statement, topic: a.topic, confidence: a.confidence, source: 'inference', updatedAt: now });
  }
  return { knowledge: [...knowledge, ...added], added };
}

/**
 * Apply a KnowledgeUpdate (model output) to a knowledge list — used by every model modify/expand step.
 * Unknown ids in `updated`/`removed` are ignored so the model cannot touch items that do not exist.
 * @param {any[]} knowledge @param {{updated: any[], removed: string[], added: any[]}} update @param {string} source
 */
export function applyKnowledgeUpdate(knowledge, update, source) {
  const now = new Date().toISOString();
  const byId = new Map(knowledge.map((k) => [k.id, k]));
  const changed = [];
  for (const u of update.updated) {
    const prev = byId.get(u.id);
    if (!prev) continue;
    if (prev.statement === u.statement && prev.topic === u.topic && prev.confidence === u.confidence) continue;
    byId.set(u.id, { ...prev, statement: u.statement, topic: u.topic, confidence: u.confidence, source, updatedAt: now });
    changed.push(u.id);
  }
  const removed = update.removed.filter((id) => byId.delete(id));
  const seen = new Set([...byId.values()].map((k) => normalize(k.statement)));
  const added = [];
  for (const a of update.added) {
    if (seen.has(normalize(a.statement))) continue;
    const item = { id: newId('k'), ...a, source, updatedAt: now };
    byId.set(item.id, item);
    added.push(item.id);
  }
  return { knowledge: [...byId.values()], diff: { changed, removed, added } };
}

const normalize = (/** @type {string} */ s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
