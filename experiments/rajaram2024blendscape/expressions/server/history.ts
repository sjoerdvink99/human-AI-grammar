// scene_history_1*: saved blended designs, persisted as JSON + PNG files under data/.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const DIR = path.resolve('data');
const FILE = path.join(DIR, 'history.json');

export interface SavedDesign {
  id: string;
  createdAt: string;
  activity: string;
  theme: string;
  prompt: string;
  /** URL of the stored environment PNG */
  environment: string;
  layout: { participantId: string; x: number; y: number; w: number; h: number }[];
}

async function load(): Promise<SavedDesign[]> {
  try {
    return JSON.parse(await readFile(FILE, 'utf8'));
  } catch {
    return [];
  }
}

export async function listHistory() {
  return (await load()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveDesign(input: Omit<SavedDesign, 'id' | 'createdAt' | 'environment'> & { environment: string }) {
  await mkdir(path.join(DIR, 'images'), { recursive: true });
  const id = randomUUID();
  const b64 = input.environment.replace(/^data:image\/\w+;base64,/, '');
  await writeFile(path.join(DIR, 'images', `${id}.png`), Buffer.from(b64, 'base64'));
  const record: SavedDesign = {
    id,
    createdAt: new Date().toISOString(),
    activity: String(input.activity ?? ''),
    theme: String(input.theme ?? ''),
    prompt: String(input.prompt ?? ''),
    environment: `/api/history/images/${id}.png`,
    layout: Array.isArray(input.layout) ? input.layout : [],
  };
  const all = await load();
  all.push(record);
  await writeFile(FILE, JSON.stringify(all, null, 2));
  return record;
}

export const imagesDir = path.join(DIR, 'images');
