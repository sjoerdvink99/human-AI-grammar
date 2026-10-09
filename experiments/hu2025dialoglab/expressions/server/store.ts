// JSON-file persistence for conversation designs and runs (saved_runs).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ConversationDesign, Run, RunSummary } from '../shared/types.ts';

const root = process.env.DATA_DIR || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
const designsDir = path.join(root, 'designs');
const runsDir = path.join(root, 'runs');
fs.mkdirSync(designsDir, { recursive: true });
fs.mkdirSync(runsDir, { recursive: true });

const safe = (id: string) => id.replace(/[^a-zA-Z0-9_-]/g, '');

export function newId(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function saveDesign(d: ConversationDesign) {
  fs.writeFileSync(path.join(designsDir, `${safe(d.id)}.json`), JSON.stringify(d, null, 2));
}
export function loadDesign(id: string): ConversationDesign | null {
  const f = path.join(designsDir, `${safe(id)}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}
export function listDesigns(): { id: string; name: string; version: number; updatedAt: string }[] {
  return fs
    .readdirSync(designsDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(fs.readFileSync(path.join(designsDir, f), 'utf8')) as ConversationDesign)
    .map(({ id, name, version, updatedAt }) => ({ id, name, version, updatedAt }))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

const runCache = new Map<string, Run>();
export function saveRun(r: Run) {
  runCache.set(r.id, r);
  fs.writeFileSync(path.join(runsDir, `${safe(r.id)}.json`), JSON.stringify(r, null, 2));
}
export function loadRun(id: string): Run | null {
  if (runCache.has(id)) return runCache.get(id)!;
  const f = path.join(runsDir, `${safe(id)}.json`);
  if (!fs.existsSync(f)) return null;
  const r = JSON.parse(fs.readFileSync(f, 'utf8')) as Run;
  runCache.set(id, r);
  return r;
}
export function deleteRun(id: string) {
  runCache.delete(id);
  const f = path.join(runsDir, `${safe(id)}.json`);
  if (fs.existsSync(f)) fs.unlinkSync(f);
}
export function listRuns(): RunSummary[] {
  return fs
    .readdirSync(runsDir)
    .filter((f) => f.endsWith('.json'))
    .map((f) => loadRun(f.replace(/\.json$/, ''))!)
    .filter(Boolean)
    .map((r) => ({
      id: r.id,
      designId: r.designId,
      designVersion: r.designVersion,
      designName: r.designName,
      mode: r.mode,
      status: r.status,
      startedAt: r.startedAt,
      turns: r.transcript.filter((t) => t.kind !== 'system').length,
    }))
    .sort((a, b) => b.startedAt - a.startedAt);
}
