import fs from 'node:fs/promises';
import path from 'node:path';
import type { HistoryEntry } from '../src/types.ts';

const FILE = path.resolve('data/history.json');

export async function readHistory(): Promise<HistoryEntry[]> {
  try {
    return JSON.parse(await fs.readFile(FILE, 'utf8'));
  } catch {
    return [];
  }
}

/** tool modify: annotation_history_1 -> annotation_history_2 (append, earlier entries kept). */
export async function appendHistory(entry: HistoryEntry): Promise<HistoryEntry[]> {
  const history = await readHistory();
  history.push(entry);
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(history, null, 2));
  return history;
}
