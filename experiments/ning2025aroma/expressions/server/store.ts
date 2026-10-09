// File-backed persistence for recipe ingestion status / recipe_knowledge and session_memory.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { IngestStatus, MemoryEvent, MemoryEventKind, RecipeKnowledge, SessionMemory } from '../shared/types';

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? 'data');
export const RECIPES_DIR = path.join(DATA_DIR, 'recipes');
export const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');
fs.mkdirSync(RECIPES_DIR, { recursive: true });
fs.mkdirSync(SESSIONS_DIR, { recursive: true });

export const newId = () => crypto.randomBytes(6).toString('hex');

export function recipeDir(id: string) {
  if (!/^[a-f0-9]{12}$/.test(id)) throw new Error('bad recipe id');
  return path.join(RECIPES_DIR, id);
}

const statuses = new Map<string, IngestStatus>();

export function saveStatus(s: IngestStatus) {
  statuses.set(s.recipeId, s);
  fs.writeFileSync(path.join(recipeDir(s.recipeId), 'status.json'), JSON.stringify(s, null, 2));
}

export function getStatus(id: string): IngestStatus | undefined {
  if (statuses.has(id)) return statuses.get(id);
  const f = path.join(recipeDir(id), 'status.json');
  if (!fs.existsSync(f)) return undefined;
  const s = JSON.parse(fs.readFileSync(f, 'utf8')) as IngestStatus;
  statuses.set(id, s);
  return s;
}

export function updateStatus(id: string, patch: Partial<IngestStatus>): IngestStatus {
  const s = { ...getStatus(id)!, ...patch };
  saveStatus(s);
  return s;
}

export function listRecipes(): { recipeId: string; title: string; stage: string }[] {
  return fs
    .readdirSync(RECIPES_DIR)
    .filter((d) => fs.existsSync(path.join(RECIPES_DIR, d, 'status.json')))
    .map((d) => getStatus(d)!)
    .map((s) => ({ recipeId: s.recipeId, title: s.title, stage: s.stage }));
}

export function getKnowledge(id: string): RecipeKnowledge {
  const s = getStatus(id);
  if (!s?.knowledge) throw new Error('recipe_knowledge not ready');
  return s.knowledge;
}

// --- session_memory -----------------------------------------------------------

/** runtime-only session state that is not part of session_memory */
export interface SessionRuntime {
  latestObservation: string | null;
  latestSegmentId: number | null;
  lastAlert: { text: string; at: number } | null;
}
const runtimes = new Map<string, SessionRuntime>();

export function runtime(sessionId: string): SessionRuntime {
  let r = runtimes.get(sessionId);
  if (!r) {
    r = { latestObservation: null, latestSegmentId: null, lastAlert: null };
    runtimes.set(sessionId, r);
  }
  return r;
}

function sessionFile(id: string) {
  if (!/^[a-f0-9]{12}$/.test(id)) throw new Error('bad session id');
  return path.join(SESSIONS_DIR, `${id}.json`);
}

export function createSession(recipeId: string): SessionMemory {
  getKnowledge(recipeId);
  const m: SessionMemory = { sessionId: newId(), recipeId, version: 1, events: [] };
  fs.writeFileSync(sessionFile(m.sessionId), JSON.stringify(m, null, 2));
  return m;
}

export function getMemory(sessionId: string): SessionMemory {
  const f = sessionFile(sessionId);
  if (!fs.existsSync(f)) throw new Error('unknown session');
  return JSON.parse(fs.readFileSync(f, 'utf8'));
}

/** tool_6 compose: append events to session_memory, producing its next version. */
export function composeMemory(
  sessionId: string,
  entries: { kind: MemoryEventKind; text: string; data?: Record<string, unknown> }[],
): SessionMemory {
  const m = getMemory(sessionId);
  const t = new Date().toISOString();
  let nextId = m.events.length ? m.events[m.events.length - 1].id + 1 : 1;
  for (const e of entries) {
    const ev: MemoryEvent = { id: nextId++, t, kind: e.kind, text: e.text, ...(e.data ? { data: e.data } : {}) };
    m.events.push(ev);
  }
  m.version += 1;
  fs.writeFileSync(sessionFile(sessionId), JSON.stringify(m, null, 2));
  return m;
}
