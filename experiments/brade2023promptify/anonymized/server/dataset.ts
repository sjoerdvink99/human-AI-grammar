/** Process 4: (r8 tabular) -> [tool_1 select] -> (r9*) -> [model_2 translate] -> (r10*). Embeddings cached on disk. */
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { embedTexts } from './steps.js';

const DATA = path.resolve(process.cwd(), 'data');
const CACHE = path.join(DATA, 'cache');

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header.map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

/** r8 */
export function loadTable(): Record<string, string>[] {
  return parseCsv(readFileSync(path.join(DATA, 'prompts.csv'), 'utf8'));
}

/** tool_1 select: r8 -> r9* (the prompt column) */
export function selectPromptColumn(table: Record<string, string>[]): string[] {
  return table.map((r) => r.prompt).filter(Boolean);
}

export function loadJson<T>(file: string): T {
  return JSON.parse(readFileSync(path.join(DATA, file), 'utf8')) as T;
}

let index: Promise<{ text: string; vec: number[] }[]> | null = null;
let ready = false;

/** r9* + r10*: built once and cached (same identifier carried forward, not recomputed). */
export function getPromptIndex(): Promise<{ text: string; vec: number[] }[]> {
  if (!index) {
    index = (async () => {
      const texts = selectPromptColumn(loadTable());
      const key = createHash('sha1').update(JSON.stringify(texts)).digest('hex').slice(0, 12);
      const file = path.join(CACHE, `prompt-embeddings-${key}.json`);
      if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
      const vecs = await embedTexts(texts);
      const built = texts.map((text, i) => ({ text, vec: vecs[i] }));
      mkdirSync(CACHE, { recursive: true });
      writeFileSync(file, JSON.stringify(built));
      return built;
    })();
    index.then(() => { ready = true; }, () => { index = null; });
  }
  return index;
}

export function indexStatus(): 'none' | 'building' | 'ready' {
  return ready ? 'ready' : index ? 'building' : 'none';
}
