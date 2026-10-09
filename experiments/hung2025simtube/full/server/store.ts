// Persistence: one folder per project under data/projects/<id>/ with state.json.
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Project } from '../shared/types.ts';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data/projects');

export const projectDir = (id: string) => path.join(DATA_DIR, id.replace(/[^a-zA-Z0-9-]/g, ''));

// Serialize writes per project so concurrent updates don't clobber each other.
const locks = new Map<string, Promise<unknown>>();

export async function loadProject(id: string): Promise<Project | null> {
  try {
    return JSON.parse(await fs.readFile(path.join(projectDir(id), 'state.json'), 'utf8'));
  } catch {
    return null;
  }
}

export async function saveProject(p: Project) {
  const file = path.join(projectDir(p.id), 'state.json');
  await fs.writeFile(file + '.tmp', JSON.stringify(p, null, 2));
  await fs.rename(file + '.tmp', file);
}

/** Atomically read-modify-write a project. */
export function updateProject(id: string, fn: (p: Project) => void | Promise<void>): Promise<Project> {
  const prev = locks.get(id) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(async () => {
    const p = await loadProject(id);
    if (!p) throw new Error('project not found');
    await fn(p);
    await saveProject(p);
    return p;
  });
  locks.set(id, next);
  return next;
}

export async function listProjects(): Promise<Project[]> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const ids = await fs.readdir(DATA_DIR);
  const all = await Promise.all(ids.map(loadProject));
  return all.filter((p): p is Project => !!p).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
