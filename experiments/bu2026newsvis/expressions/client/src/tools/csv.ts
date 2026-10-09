import type { Table, Cell } from '../../../shared/types.ts';

/** Parses an uploaded CSV into a Table (uploaded_table). Numbers are converted where the whole cell is numeric. */
export function parseCsv(text: string): Table {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === ';' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  if (rows.length < 2) throw new Error('CSV needs a header row and at least one data row');
  const columns = rows[0].map((c, i) => c.trim() || `col${i + 1}`);
  const parse = (v: string): Cell => {
    const t = v.trim();
    if (t === '') return null;
    const n = Number(t.replace(/,/g, ''));
    return /^-?[\d,]*\.?\d+(e-?\d+)?$/i.test(t) && !Number.isNaN(n) ? n : t;
  };
  return { columns, rows: rows.slice(1).map((r) => Object.fromEntries(columns.map((c, i) => [c, parse(r[i] ?? '')]))) };
}
