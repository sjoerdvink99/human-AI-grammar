import type { Dataset } from '../types';

/** tool: parse CSV text into r2 (minimal RFC-4180: quoted fields, commas, newlines). */
export function parseCsv(text: string): Dataset {
  const records: string[][] = [];
  let field = '';
  let row: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((v) => v !== '')) records.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v !== '')) records.push(row);
  const [header = [], ...body] = records;
  const columns = header.map((h) => h.trim());
  return { columns, rows: body.map((r) => Object.fromEntries(columns.map((c, i) => [c, (r[i] ?? '').trim()]))) };
}

export function isNumeric(v: string): boolean {
  return v.trim() !== '' && Number.isFinite(Number(v));
}
export function isTemporal(v: string): boolean {
  return !isNumeric(v) && /\d{4}-\d{2}/.test(v) && Number.isFinite(Date.parse(v));
}
