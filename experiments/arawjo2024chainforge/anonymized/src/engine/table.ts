/** P14 [tool translate]: r7 records → r71 table (and CSV) */
import type { EvaluatedRecord, ResponseRecord, TableData } from '../types';

export function recordsToTable(records: (ResponseRecord | EvaluatedRecord)[]): TableData {
  const varNames = [...new Set(records.flatMap((r) => Object.keys(r.vars)))];
  const metaNames = [...new Set(records.flatMap((r) => Object.keys(r.metavars)))].filter((m) => !varNames.includes(m));
  const hasEval = records.some((r) => 'eval' in r);
  const columns = [...varNames, ...metaNames.map((m) => `#${m}`), 'model', 'sample', 'prompt', 'response', ...(hasEval ? ['eval'] : []), 'error'];
  const rows = records.map((r) => [
    ...varNames.map((v) => r.vars[v] ?? ''),
    ...metaNames.map((m) => r.metavars[m] ?? ''),
    r.model,
    String(r.sample + 1),
    r.prompt,
    r.response,
    ...(hasEval ? [String((r as EvaluatedRecord).eval?.value ?? '')] : []),
    r.error ?? (r as EvaluatedRecord).eval?.error ?? '',
  ]);
  return { columns, rows };
}

const esc = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
export function tableToCsv(t: TableData): string {
  return [t.columns, ...t.rows].map((r) => r.map(esc).join(',')).join('\n');
}

/** parse CSV text into a table (used to import r29) */
export function parseCsv(text: string): TableData {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [columns = [], ...rest] = rows.filter((r) => r.some((c) => c.trim() !== ''));
  return { columns: columns.map((c) => c.trim()), rows: rest.map((r) => columns.map((_, i) => r[i] ?? '')) };
}
