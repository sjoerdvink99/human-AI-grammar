// tool_3 — local JSON knowledge storage and management.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const DEFAULT_FILE = process.env.STORE_FILE || path.resolve('data/store.json');

const empty = () => ({ onboarding: null, taskHistories: [], userKnowledge: [], knowledgeVersions: [] });

export class Store {
  constructor(file = DEFAULT_FILE) {
    this.file = file;
    this.data = empty();
    if (fs.existsSync(file)) {
      try { this.data = { ...empty(), ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { /* start fresh */ }
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }

  reset() { this.data = empty(); this.save(); }

  /**
   * Serialize read-modify-write cycles on user_knowledge so that concurrent processes
   * (an answered question and search feedback) never overwrite each other's update.
   */
  withKnowledgeLock(fn) {
    const run = (this._lock || Promise.resolve()).then(fn, fn);
    this._lock = run.catch(() => {});
    return run;
  }

  get taskHistories() { return this.data.taskHistories; }
  get userKnowledge() { return this.data.userKnowledge; }
  get knowledgeVersion() { return this.data.knowledgeVersions.length; }

  /** Process 1: compose initial_preferences into seed task_histories (one per surveyed item). */
  composeSeedHistories(initialPreferences, goals) {
    this.data.onboarding = { goals, initialPreferences, at: new Date().toISOString() };
    const seeds = initialPreferences.map((p) => ({
      id: newId('task'),
      source: 'onboarding',
      query: `${p.item}: ${p.question}`,
      searchTask: { itemType: p.item, goal: goals.join('; '), constraints: [], searchQueries: [] },
      inferredInterests: p.selected,
      results: null,
      feedback: { wanted: p.selected, unwanted: [], notes: p.other || '' },
      createdAt: new Date().toISOString(),
    }));
    this.data.taskHistories = [...this.data.taskHistories.filter((t) => t.source !== 'onboarding'), ...seeds];
    this.save();
    return this.data.taskHistories;
  }

  /** Replace the whole knowledge set with a new version, keeping the previous one for comparison. */
  commitKnowledge(items, reason) {
    this.data.knowledgeVersions.push({ version: this.knowledgeVersion + 1, reason, at: new Date().toISOString(), items: this.data.userKnowledge });
    this.data.userKnowledge = items.map(normalizeKnowledge);
    this.save();
    return this.data.userKnowledge;
  }

  /** Process 5: compose search_feedback into task_histories (task_histories_1 → task_histories_2). */
  addTaskHistory({ query, searchTask, inferredInterests, results, feedback }) {
    const entry = { id: newId('task'), source: 'search', query, searchTask, inferredInterests, results, feedback, createdAt: new Date().toISOString() };
    this.data.taskHistories.push(entry);
    this.save();
    return entry;
  }

  /** Process 5: compose adopted_knowledge into user_knowledge (user_knowledge_3 → user_knowledge_4). */
  adoptKnowledge(adopted) {
    const added = adopted.map((a) => normalizeKnowledge({ content: a.content, scope: a.scope, confidence: a.confidence, origin: 'generalized from history' }));
    return this.commitKnowledge([...this.data.userKnowledge, ...added], `adopted ${added.length} proposal(s)`);
  }
}

export function newId(prefix) { return `${prefix}_${crypto.randomBytes(4).toString('hex')}`; }

export function normalizeKnowledge(k) {
  return {
    id: k.id || newId('pref'),
    content: String(k.content || '').trim(),
    scope: String(k.scope || '').trim(),
    confidence: clamp01(Number(k.confidence)),
    origin: k.origin || 'model',
    updatedAt: new Date().toISOString(),
  };
}

export const clamp01 = (x) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0.5);

const tokens = (s) => new Set(String(s).toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 2) || []);
export function jaccard(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size && !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter);
}

export const OVERLAP = { minSupport: 2, minConfidence: 0.6, maxDuplicateJaccard: 0.5 };

/**
 * tool_3 select — the overlap criterion (not defined by the design; see NOTES.md):
 * a proposal is adopted when ≥2 of its supporting tasks overlap with the related tasks,
 * its confidence is ≥ 0.6, and it does not duplicate an existing preference.
 */
export function selectAdoptable(proposals, confidences, relatedTaskIds, existing) {
  const related = new Set(relatedTaskIds);
  const evaluated = proposals.map((p, i) => {
    const confidence = clamp01(confidences[i]);
    const support = new Set((p.supportingTaskIds || []).filter((id) => related.has(id))).size;
    const duplicate = existing.some((k) => jaccard(`${k.content} ${k.scope}`, `${p.content} ${p.scope}`) >= OVERLAP.maxDuplicateJaccard);
    const adopted = support >= OVERLAP.minSupport && confidence >= OVERLAP.minConfidence && !duplicate;
    return { ...p, confidence, overlap: { support, duplicate }, adopted };
  });
  return { evaluated, adopted: evaluated.filter((p) => p.adopted) };
}
