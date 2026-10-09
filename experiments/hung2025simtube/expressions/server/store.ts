// Persistence: one JSON file per project under data/projects/<id>/project.json.
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './types.ts';

export const PROJECTS_DIR = path.resolve('data/projects');
const cache = new Map<string, Project>();

export function projectDir(id: string) {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new Error('bad project id');
  return path.join(PROJECTS_DIR, id);
}

export function saveProject(p: Project) {
  cache.set(p.id, p);
  const dir = projectDir(p.id);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, 'project.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(p, null, 2));
  fs.renameSync(tmp, path.join(dir, 'project.json'));
}

export function getProject(id: string): Project | undefined {
  if (cache.has(id)) return cache.get(id);
  const file = path.join(projectDir(id), 'project.json');
  if (!fs.existsSync(file)) return undefined;
  const p = JSON.parse(fs.readFileSync(file, 'utf8')) as Project;
  // runs interrupted by a server restart can never finish
  for (const r of p.runs) if (r.status === 'running') {
    r.status = 'error';
    r.error = 'Interrupted (server restarted).';
  }
  cache.set(id, p);
  return p;
}

export function listProjects(): Project[] {
  if (!fs.existsSync(PROJECTS_DIR)) return [];
  return fs
    .readdirSync(PROJECTS_DIR)
    .map((id) => {
      try {
        return getProject(id);
      } catch {
        return undefined;
      }
    })
    .filter((p): p is Project => !!p)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
