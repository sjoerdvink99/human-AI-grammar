// annotation_history: persisted past annotations and their confirmed purposes.
// Process 2, [tool match]  -> matchHistory()
// Process 2, [tool modify] -> addHistory()
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { HistoryEntry, StrokeType } from '../src/types.ts';

const FILE = path.resolve('data/annotation_history.json');

export async function loadHistory(): Promise<HistoryEntry[]> {
  try {
    return JSON.parse(await readFile(FILE, 'utf8')) as HistoryEntry[];
  } catch {
    return [];
  }
}

/** [tool modify]: annotation_history_1 -> annotation_history_2 */
export async function addHistory(entry: Omit<HistoryEntry, 'id' | 'createdAt'>): Promise<HistoryEntry> {
  const history = await loadHistory();
  const saved: HistoryEntry = { ...entry, id: randomUUID(), createdAt: new Date().toISOString() };
  history.push(saved);
  await mkdir(path.dirname(FILE), { recursive: true });
  await writeFile(FILE, JSON.stringify(history, null, 2));
  return saved;
}

const tokens = (s: string) =>
  new Set(s.toLowerCase().replace(/[^a-z0-9\s']/g, ' ').split(/\s+/).filter((t) => t.length > 2));

function jaccard<T>(a: Set<T>, b: Set<T>): number {
  if (!a.size && !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/** [tool match]: similar past annotations by stroke kind and text. */
export function matchHistory(
  history: HistoryEntry[],
  strokeTypes: StrokeType[],
  annotatedText: string,
  k = 3,
): HistoryEntry[] {
  const st = new Set(strokeTypes);
  const tt = tokens(annotatedText);
  return history
    .map((h, i) => ({
      h,
      score:
        0.6 * jaccard(st, new Set(h.strokeTypes)) +
        0.4 * jaccard(tt, tokens(h.annotatedText)) +
        0.01 * (i / Math.max(1, history.length)), // slight recency preference
    }))
    .filter((x) => x.score > 0.15)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((x) => x.h);
}
