// File-backed persistence for projects (page r1, elements r2*, scenes r3, narrations r4*).
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const PROJ_DIR = path.join(DATA_DIR, 'projects');
export const AUDIO_DIR = path.join(DATA_DIR, 'audio');

await fs.mkdir(PROJ_DIR, { recursive: true });
await fs.mkdir(AUDIO_DIR, { recursive: true });

export const newId = () => crypto.randomBytes(6).toString('hex');
const file = (id) => {
  if (!/^[a-f0-9]{12}$/.test(id)) throw new Error('bad id');
  return path.join(PROJ_DIR, `${id}.json`);
};

export function emptyProject() {
  return {
    id: newId(),
    createdAt: new Date().toISOString(),
    page: { title: '', text: '', setting: '', mood: '', age: '' },
    elements: [],
    scenes: [],
    currentScene: -1,
    narrations: [],
  };
}

export async function listProjects() {
  const names = await fs.readdir(PROJ_DIR);
  const out = [];
  for (const n of names.filter((n) => n.endsWith('.json'))) {
    const p = JSON.parse(await fs.readFile(path.join(PROJ_DIR, n), 'utf8'));
    out.push({ id: p.id, title: p.page.title || '(untitled)', createdAt: p.createdAt });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getProject(id) {
  return JSON.parse(await fs.readFile(file(id), 'utf8'));
}

export async function saveProject(p) {
  await fs.writeFile(file(p.id), JSON.stringify(p, null, 2));
  return p;
}
