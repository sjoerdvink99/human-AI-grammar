// tool_1 (data storage half): a JSON-file store for spaces, pages, vectors and widgets.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { DB, Space } from './types.ts';

const FILE = process.env.SYSTEMX_DB ?? path.resolve('data/db.json');

let db: DB = load();

function load(): DB {
  try {
    const d = JSON.parse(fs.readFileSync(FILE, 'utf8')) as DB;
    // Mark interrupted jobs as failed after a restart.
    for (const s of d.spaces) {
      for (const p of s.pages) if (p.summaryStatus === 'running' || p.summaryStatus === 'pending') p.summaryStatus = 'error', p.summaryError = 'interrupted';
      for (const m of s.chat) if (m.status === 'running') m.status = 'error', m.error = 'interrupted';
      for (const w of s.widgets) if (w.status === 'running' || w.status === 'pending') w.status = 'error', w.error = 'interrupted';
      for (const r of s.reviewSets) if (r.status === 'running') r.status = 'error', r.error = 'interrupted';
    }
    return d;
  } catch {
    return { spaces: [] };
  }
}

let timer: NodeJS.Timeout | null = null;
export function save() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE + '.tmp', JSON.stringify(db));
    fs.renameSync(FILE + '.tmp', FILE);
  }, 200);
}

export function getDB() {
  return db;
}

export function getSpace(id: string): Space {
  const s = db.spaces.find((x) => x.id === id);
  if (!s) throw Object.assign(new Error('space not found'), { status: 404 });
  return s;
}

export function newId(prefix = '') {
  return prefix + crypto.randomBytes(6).toString('hex');
}

export function now() {
  return new Date().toISOString();
}
