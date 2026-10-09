// dataset: CSV parsing and conversion into Doc rows (tool step), plus the bundled sample.
import Papa from 'papaparse';
import { readFileSync } from 'node:fs';
import type { Doc, Settings } from './types.ts';

export function parseCsv(text: string): { columns: string[]; rows: Record<string, string>[] } {
  const res = Papa.parse<Record<string, string>>(text.trim(), { header: true, skipEmptyLines: true });
  const columns = res.meta.fields ?? [];
  const rows = res.data.map((r) => Object.fromEntries(columns.map((c) => [c, String(r[c] ?? '').trim()])));
  return { columns, rows };
}

export function rowsToDocs(rows: Record<string, string>[], s: Pick<Settings, 'textColumn' | 'idColumn'>): Doc[] {
  const seen = new Set<string>();
  return rows
    .map((r, i) => {
      let id = s.idColumn && r[s.idColumn] ? r[s.idColumn] : String(i + 1);
      while (seen.has(id)) id = `${id}_`;
      seen.add(id);
      const meta = { ...r };
      delete meta[s.textColumn];
      return { id, text: r[s.textColumn] ?? '', meta };
    })
    .filter((d) => d.text.length > 0);
}

/** Guess: text column = longest average length; id column = column named id. */
export function guessColumns(columns: string[], rows: Record<string, string>[]) {
  const avg = (c: string) => rows.reduce((a, r) => a + (r[c]?.length ?? 0), 0) / (rows.length || 1);
  const textColumn = [...columns].sort((a, b) => avg(b) - avg(a))[0] ?? '';
  const idColumn = columns.find((c) => c.toLowerCase() === 'id') ?? '';
  const sliceColumns = columns.filter((c) => {
    if (c === textColumn || c === idColumn) return false;
    const n = new Set(rows.map((r) => r[c])).size;
    return n >= 2 && n <= 8;
  });
  return { textColumn, idColumn, sliceColumns };
}

export function loadSample() {
  const text = readFileSync(new URL('../data/sample_park_feedback.csv', import.meta.url), 'utf8');
  return { name: 'sample_park_feedback.csv', ...parseCsv(text) };
}
