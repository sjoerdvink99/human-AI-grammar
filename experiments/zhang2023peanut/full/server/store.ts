import fs from 'node:fs/promises';
import path from 'node:path';
import type { Project } from '../shared/types.js';

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? 'data');

export const projectDir = (id: string) => {
  if (!/^[a-z0-9-]+$/i.test(id)) throw new Error('bad project id');
  return path.join(DATA_DIR, id);
};
export const framePath = (id: string, i: number) => path.join(projectDir(id), 'frames', `${pad(i)}.jpg`);
export const spectrogramPath = (id: string, i: number) => path.join(projectDir(id), 'spec', `${pad(i)}.png`);
export const pad = (i: number) => String(i).padStart(4, '0');

export async function loadProject(id: string): Promise<Project> {
  return JSON.parse(await fs.readFile(path.join(projectDir(id), 'project.json'), 'utf8'));
}

// Serialise writes per project so concurrent saves (e.g. a training result landing during an edit) don't interleave.
const locks = new Map<string, Promise<unknown>>();
export async function updateProject(id: string, fn: (p: Project) => Project | void): Promise<Project> {
  const prev = locks.get(id) ?? Promise.resolve();
  const next = prev.then(async () => {
    const p = await loadProject(id);
    const res = fn(p) ?? p;
    await saveProject(res);
    return res;
  });
  locks.set(id, next.catch(() => undefined));
  return next;
}

export async function saveProject(p: Project) {
  const dir = projectDir(p.video.id);
  await fs.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, 'project.json.tmp');
  await fs.writeFile(tmp, JSON.stringify(p));
  await fs.rename(tmp, path.join(dir, 'project.json'));
}

export async function listProjects() {
  try {
    const ids = await fs.readdir(DATA_DIR);
    const out = [];
    for (const id of ids) {
      try {
        const p = await loadProject(id);
        out.push({ ...p.video, keyframes: p.keyframeAnnotations.length });
      } catch { /* skip */ }
    }
    return out;
  } catch {
    return [];
  }
}

/** Per-project cache of model outputs per frame, so revisiting a frame does not re-run models. */
const caches = new Map<string, Record<string, unknown>>();
export async function readCache(id: string): Promise<Record<string, unknown>> {
  let c = caches.get(id);
  if (!c) {
    try {
      c = JSON.parse(await fs.readFile(path.join(projectDir(id), 'cache.json'), 'utf8')) as Record<string, unknown>;
    } catch {
      c = {};
    }
    caches.set(id, c);
  }
  return c;
}
const cacheWrites = new Map<string, Promise<void>>();
export async function writeCache(id: string, key: string, value: unknown) {
  const c = await readCache(id);
  c[key] = value;
  const prev = cacheWrites.get(id) ?? Promise.resolve();
  const next = prev.then(() => fs.writeFile(path.join(projectDir(id), 'cache.json'), JSON.stringify(c))).catch(() => undefined);
  cacheWrites.set(id, next);
  await next;
}
export async function clearCacheKeys(id: string, prefix: string) {
  const c = await readCache(id);
  for (const k of Object.keys(c)) if (k.startsWith(prefix)) delete c[k];
}
