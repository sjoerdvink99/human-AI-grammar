import Papa from 'papaparse';
import type { Corpus } from '../types';

export function parseCorpus(name: string, csvText: string): Corpus {
  const parsed = Papa.parse<Record<string, string>>(csvText, { header: true, skipEmptyLines: true });
  const columns = parsed.meta.fields ?? [];
  if (!columns.length || !parsed.data.length) throw new Error('CSV has no header or rows');
  const rows = parsed.data.map((r) => Object.fromEntries(columns.map((c) => [c, String(r[c] ?? '')])));
  const avgLen = (c: string) => rows.reduce((s, r) => s + r[c].length, 0) / rows.length;
  const named = columns.filter((c) => /^(title|headline|text|body|abstract|content|description|summary)$/i.test(c));
  const longest = [...columns].sort((a, b) => avgLen(b) - avgLen(a))[0];
  const idColumn = columns.find((c) => /^id$/i.test(c)) ?? '';
  return { name, columns, rows, idColumn, textColumns: named.length ? named : [longest] };
}

export function docText(corpus: Corpus, row: number) {
  const r = corpus.rows[row];
  return corpus.textColumns.map((c) => r[c]).filter(Boolean).join('. ');
}

export function docId(corpus: Corpus, row: number) {
  return corpus.idColumn ? corpus.rows[row][corpus.idColumn] : String(row + 1);
}

/** tool_1 translate: documents -> exported table (CSV download). */
export function downloadCsv(filename: string, records: Record<string, unknown>[]) {
  const blob = new Blob([Papa.unparse(records)], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}
