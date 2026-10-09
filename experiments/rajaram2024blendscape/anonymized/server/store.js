// Persistence for the r14* collection (saved designs), as a JSON file.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
const FILE = path.join(DATA_DIR, 'designs.json');

export async function listDesigns() {
  try {
    return JSON.parse(await readFile(FILE, 'utf8'));
  } catch {
    return [];
  }
}

export async function addDesign(record) {
  if (!record || typeof record !== 'object' || !record.id || !record.scene || !record.layout) {
    throw new Error('design record needs id, scene, and layout');
  }
  const all = await listDesigns();
  all.unshift(record);
  await mkdir(DATA_DIR, { recursive: true });
  await writeFile(FILE, JSON.stringify(all));
  return record;
}
