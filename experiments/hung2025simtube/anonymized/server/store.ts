import fs from 'node:fs';
import path from 'node:path';
import type { Project } from '../shared/types.ts';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const cache = new Map<string, Project>();

export const projectDir = (id: string) => path.join(DATA_DIR, id);
/** Convert a /data/... URL to an absolute file path. */
export const urlToPath = (url: string) => path.join(DATA_DIR, url.replace(/^\/data\//, ''));

export function saveProject(p: Project) {
  cache.set(p.id, p);
  fs.writeFileSync(path.join(projectDir(p.id), 'project.json'), JSON.stringify(p, null, 2));
}

export function loadProject(id: string): Project | null {
  if (!/^[a-z0-9-]+$/i.test(id)) return null;
  if (cache.has(id)) return cache.get(id)!;
  const file = path.join(projectDir(id), 'project.json');
  if (!fs.existsSync(file)) return null;
  const p = JSON.parse(fs.readFileSync(file, 'utf8')) as Project;
  if (p.status === 'running') {
    p.status = 'error';
    p.error = 'Server restarted while the analysis was running. Re-run the analysis.';
  }
  cache.set(id, p);
  return p;
}

export function listProjects(): Pick<Project, 'id' | 'createdAt' | 'metadata' | 'thumbnail' | 'status'>[] {
  return fs
    .readdirSync(DATA_DIR)
    .map((id) => loadProject(id))
    .filter((p): p is Project => !!p)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(({ id, createdAt, metadata, thumbnail, status }) => ({ id, createdAt, metadata, thumbnail, status }));
}
