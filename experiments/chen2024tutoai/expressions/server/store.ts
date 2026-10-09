// Project persistence: one JSON file per project, with the video and frames beside it.
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Project } from './types.ts';

export const DATA_DIR = resolve(process.env.DATA_DIR || 'data/projects');
mkdirSync(DATA_DIR, { recursive: true });

export const projectDir = (id: string) => {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('bad project id');
  return join(DATA_DIR, id);
};
export const framesDir = (id: string) => join(projectDir(id), 'frames');

const cache = new Map<string, Project>();

export function loadProject(id: string): Project | null {
  if (cache.has(id)) return cache.get(id)!;
  const file = join(projectDir(id), 'project.json');
  if (!existsSync(file)) return null;
  const p = JSON.parse(readFileSync(file, 'utf8')) as Project;
  cache.set(id, p);
  return p;
}

export function saveProject(p: Project): void {
  cache.set(p.id, p);
  const dir = projectDir(p.id);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, 'project.json.tmp');
  writeFileSync(tmp, JSON.stringify(p, null, 2));
  renameSync(tmp, join(dir, 'project.json'));
}

export function updateProject(id: string, fn: (p: Project) => void): Project {
  const p = loadProject(id);
  if (!p) throw new Error(`project ${id} not found`);
  fn(p);
  saveProject(p);
  return p;
}

export function listProjects(): Pick<Project, 'id' | 'name' | 'createdAt'>[] {
  return readdirSync(DATA_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(DATA_DIR, d.name, 'project.json')))
    .map((d) => loadProject(d.name)!)
    .filter(Boolean)
    .map(({ id, name, createdAt }) => ({ id, name, createdAt }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function emptyProject(id: string, name: string): Project {
  const idle = { status: 'idle' as const, message: '' };
  return {
    id,
    name,
    createdAt: new Date().toISOString(),
    video_1: null,
    frames: [],
    transcript_1: [],
    steps_1: null,
    thumbnail_candidates_1: null,
    objects_1: null,
    object_frames_1: null,
    object_regions_1: null,
    step_objects_1: null,
    dependencies_1: null,
    steps_2: null,
    thumbnails_1: {},
    objects_2: null,
    step_objects_2: null,
    object_images_1: {},
    object_regions_2: null,
    dependencies_2: null,
    dependencies_3: null,
    processes: { p1: { ...idle }, p2: { ...idle }, p3: { ...idle } },
  };
}
