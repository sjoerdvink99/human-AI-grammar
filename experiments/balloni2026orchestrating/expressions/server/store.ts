// Project persistence: one JSON file per project under data/<id>/project.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { Project, Step } from '../shared/types.ts';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const cache = new Map<string, Project>();

export function projectDir(id: string): string {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error('bad project id');
  return path.join(DATA_DIR, id);
}

export function filePath(id: string, name: string): string {
  return path.join(projectDir(id), path.basename(name));
}

export function newId(): string {
  return `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
}

export function save(p: Project): void {
  cache.set(p.id, p);
  fs.mkdirSync(projectDir(p.id), { recursive: true });
  const f = path.join(projectDir(p.id), 'project.json');
  fs.writeFileSync(f + '.tmp', JSON.stringify(p, null, 1));
  fs.renameSync(f + '.tmp', f);
}

export function load(id: string): Project | undefined {
  if (cache.has(id)) return cache.get(id);
  try {
    const p = JSON.parse(fs.readFileSync(path.join(projectDir(id), 'project.json'), 'utf8')) as Project;
    cache.set(id, p);
    return p;
  } catch {
    return undefined;
  }
}

export function list(): { id: string; createdAt: string; description: string }[] {
  return fs
    .readdirSync(DATA_DIR)
    .map((id) => load(id))
    .filter((p): p is Project => !!p)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((p) => ({ id: p.id, createdAt: p.createdAt, description: p.description }));
}

export function writeFile(id: string, name: string, data: Buffer | string): string {
  fs.writeFileSync(filePath(id, name), data);
  return name;
}

/** Run a step, recording its status on the project as it goes. */
export async function runStep<T>(p: Project, steps: Step[], key: string, fn: () => Promise<T> | T): Promise<T> {
  const step = steps.find((s) => s.key === key)!;
  step.status = 'running';
  step.error = undefined;
  save(p);
  const t0 = Date.now();
  try {
    const r = await fn();
    step.status = 'done';
    step.ms = Date.now() - t0;
    save(p);
    return r;
  } catch (e) {
    step.status = 'error';
    step.error = (e as Error).message;
    step.ms = Date.now() - t0;
    save(p);
    throw e;
  }
}
