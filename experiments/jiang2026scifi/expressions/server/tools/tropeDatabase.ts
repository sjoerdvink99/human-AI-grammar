// trope_database (artifact tabular): loaded from server/data/tropes.csv
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { Trope } from '../../shared/types.ts';

/** Minimal RFC-4180 CSV parser (quoted fields, escaped quotes, commas/newlines in quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((f) => f.length > 0)) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f.length > 0)) rows.push(row);
  return rows;
}

export function tropesFromCsv(text: string): Trope[] {
  const [header, ...rows] = parseCsv(text);
  const idx = (name: string) => {
    const i = header.indexOf(name);
    if (i < 0) throw new Error(`tropes.csv missing column ${name}`);
    return i;
  };
  const cols = { id: idx('id'), name: idx('name'), category: idx('category'), description: idx('description'), example: idx('example') };
  return rows.map((r) => ({
    id: r[cols.id],
    name: r[cols.name],
    category: r[cols.category],
    description: r[cols.description],
    example: r[cols.example],
  }));
}

let cache: Trope[] | null = null;
export function loadTropeDatabase(): Trope[] {
  if (!cache) {
    const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'data', 'tropes.csv');
    cache = tropesFromCsv(readFileSync(file, 'utf8'));
  }
  return cache;
}

export function getTrope(id: string): Trope {
  const t = loadTropeDatabase().find((x) => x.id === id);
  if (!t) throw new HttpError(400, `Unknown trope id: ${id}`);
  return t;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}
