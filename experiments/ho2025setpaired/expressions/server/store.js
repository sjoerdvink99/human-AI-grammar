// Project persistence: one JSON file per project, keeping every version of learning_contents.

import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const DIR = process.env.DATA_DIR || join(process.cwd(), 'data', 'projects');

export function createProject(fields) {
  mkdirSync(DIR, { recursive: true });
  const p = { id: randomUUID().slice(0, 8), createdAt: new Date().toISOString(), status: 'new', learningContents: [], history: [], delegation: null, ...fields };
  save(p);
  return p;
}

export function load(id) {
  const f = join(DIR, `${id.replace(/[^\w-]/g, '')}.json`);
  if (!existsSync(f)) return null;
  return JSON.parse(readFileSync(f, 'utf8'));
}

export function save(p) {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(join(DIR, `${p.id}.json`), JSON.stringify(p, null, 1));
  return p;
}

export function list() {
  if (!existsSync(DIR)) return [];
  return readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')))
    .map(({ id, bookId, createdAt, status, concepts }) => ({ id, bookId, createdAt, status, concepts }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** learning_contents_n → learning_contents_n+1, keeping the earlier version for undo/compare. */
export function pushVersion(p, learningContents, reason, changed = []) {
  if (p.learningContents.length) p.history.push({ version: p.version, learningContents: p.learningContents, concepts: p.concepts, reason: p.lastReason });
  p.version = (p.version || 0) + 1;
  p.learningContents = learningContents;
  p.lastReason = reason;
  p.lastChanged = changed;
  return p;
}

export function undo(p) {
  const prev = p.history.pop();
  if (!prev) throw new Error('nothing to undo');
  p.learningContents = prev.learningContents;
  p.concepts = prev.concepts;
  p.version = prev.version;
  p.lastReason = prev.reason;
  p.lastChanged = [];
  return p;
}
