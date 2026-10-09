// JSON-file persistence: one file per analysis in data/.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

const DIR = process.env.DATA_DIR || path.resolve('data');

export function newId() { return crypto.randomUUID(); }

export async function save(analysis) {
  await fs.mkdir(DIR, { recursive: true });
  analysis.updatedAt = new Date().toISOString();
  await fs.writeFile(path.join(DIR, `${analysis.id}.json`), JSON.stringify(analysis, null, 2));
  return analysis;
}

export async function load(id) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  try { return JSON.parse(await fs.readFile(path.join(DIR, `${id}.json`), 'utf8')); } catch { return null; }
}

export async function list() {
  try {
    const files = (await fs.readdir(DIR)).filter(f => f.endsWith('.json'));
    const items = await Promise.all(files.map(async f => JSON.parse(await fs.readFile(path.join(DIR, f), 'utf8'))));
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(a => ({ id: a.id, createdAt: a.createdAt, status: a.status, weeks: a.weeks, totalVideos: a.weeklyMetadata?.totalVideos }));
  } catch { return []; }
}
