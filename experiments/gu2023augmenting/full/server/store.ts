import fs from 'node:fs/promises';
import path from 'node:path';
import type { Scan } from '../shared/types';

export const DATA_DIR = path.resolve(process.env.DATA_DIR ?? 'data/scans');
export const TILE_SIZE = Number(process.env.TILE_SIZE ?? 512);

export const scanDir = (id: string) => {
  if (!/^[a-z0-9-]+$/i.test(id)) throw new Error('bad scan id');
  return path.join(DATA_DIR, id);
};

export async function readJson<T>(file: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

export async function listScans(): Promise<Scan[]> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const ids = await fs.readdir(DATA_DIR);
  const scans: Scan[] = [];
  for (const id of ids) {
    const s = await readJson<Scan>(path.join(DATA_DIR, id, 'scan.json'));
    if (s) scans.push(s);
  }
  return scans.sort((a, b) => a.name.localeCompare(b.name));
}
