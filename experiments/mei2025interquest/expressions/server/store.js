// @ts-check
// Persistent application state. Versioned representations keep every version.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

const FILE = resolve(process.env.DATA_FILE || 'data/state.json');

/**
 * @typedef {import('zod').infer<typeof import('./schemas.js').Knowledge>} Knowledge
 * @typedef {import('zod').infer<typeof import('./schemas.js').TaskHistory>} TaskHistory
 * @typedef {{version: number, createdAt: string, reason: string, items: Knowledge[]}} KnowledgeVersion
 * @typedef {{version: number, createdAt: string, reason: string, items: TaskHistory[]}} HistoryVersion
 * @typedef {{
 *   id: string, createdAt: string, query: string,
 *   searchTask?: any, relatedTasks?: any[], relevantKnowledge?: any[], interests?: string[],
 *   resultsTable?: any, clarification?: any, exploration?: any, feedback?: any, feedbackResult?: any
 * }} SearchSession
 * @typedef {{
 *   initialPreferences: any[],
 *   knowledgeVersions: KnowledgeVersion[],
 *   historyVersions: HistoryVersion[],
 *   sessions: SearchSession[],
 * }} AppState
 */

/** @returns {AppState} */
function empty() {
  return { initialPreferences: [], knowledgeVersions: [], historyVersions: [], sessions: [] };
}

/** @type {AppState} */
let state = load();

function load() {
  try {
    if (existsSync(FILE)) return { ...empty(), ...JSON.parse(readFileSync(FILE, 'utf8')) };
  } catch { /* fall through */ }
  return empty();
}

export function save() {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify(state, null, 2));
}

export function getState() { return state; }
export function reset() { state = empty(); save(); }

export const newId = (/** @type {string} */ prefix) => `${prefix}_${randomUUID().slice(0, 8)}`;

/** Current user_knowledge (latest version). */
export function currentKnowledge() {
  return state.knowledgeVersions.at(-1)?.items ?? [];
}
/** Current task_histories (latest version). */
export function currentHistories() {
  return state.historyVersions.at(-1)?.items ?? [];
}

/** Commit a new version of user_knowledge (x_n → x_n+1); earlier versions are kept. */
export function commitKnowledge(/** @type {Knowledge[]} */ items, /** @type {string} */ reason) {
  const version = (state.knowledgeVersions.at(-1)?.version ?? 0) + 1;
  state.knowledgeVersions.push({ version, createdAt: new Date().toISOString(), reason, items });
  save();
  return version;
}

/** Commit a new version of task_histories. */
export function commitHistories(/** @type {TaskHistory[]} */ items, /** @type {string} */ reason) {
  const version = (state.historyVersions.at(-1)?.version ?? 0) + 1;
  state.historyVersions.push({ version, createdAt: new Date().toISOString(), reason, items });
  save();
  return version;
}

export function getSession(/** @type {string} */ id) {
  const s = state.sessions.find((x) => x.id === id);
  if (!s) throw Object.assign(new Error('Unknown search session'), { status: 404 });
  return s;
}

export function addSession(/** @type {string} */ query) {
  /** @type {SearchSession} */
  const s = { id: newId('search'), createdAt: new Date().toISOString(), query };
  state.sessions.push(s);
  save();
  return s;
}
