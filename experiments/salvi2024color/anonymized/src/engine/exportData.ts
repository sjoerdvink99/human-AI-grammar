import type { Cell, ExportConfig, Row, Table } from './types';

/** P6 [tool translate]: r7 + r17 → r18. Selects columns, limits rows and rounds numbers. */
export function exportTable(table: Table, config: ExportConfig): Table {
  const cols = table.columns.filter((c) => config.columns.includes(c));
  const limit = config.rowLimit && config.rowLimit > 0 ? config.rowLimit : table.rows.length;
  const columns = config.includeIndex ? ['index', ...cols] : cols;
  const rows: Row[] = table.rows.slice(0, limit).map((r, i) => {
    const out: Row = {};
    if (config.includeIndex) out.index = i + 1;
    for (const c of cols) {
      const v = r[c];
      out[c] = typeof v === 'number' ? roundTo(v, config.decimals) : v;
    }
    return out;
  });
  return { columns, rows };
}

function roundTo(v: number, d: number): number {
  const f = 10 ** Math.max(0, Math.min(10, d));
  return Math.round(v * f) / f;
}

export function serialize(table: Table, format: 'csv' | 'json'): string {
  if (format === 'json') return JSON.stringify(table.rows, null, 2);
  return toCSV(table);
}

function csvCell(v: Cell | undefined): string {
  const s = v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCSV(table: Table): string {
  const lines = [table.columns.map(csvCell).join(',')];
  for (const r of table.rows) lines.push(table.columns.map((c) => csvCell(r[c])).join(','));
  return lines.join('\n');
}

/** Minimal RFC-4180 CSV parser; numeric-looking cells become numbers. */
export function parseCSV(text: string): Table {
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      record.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || record.length) {
    record.push(field);
    records.push(record);
  }
  const nonEmpty = records.filter((r) => r.some((c) => c.trim() !== ''));
  if (!nonEmpty.length) return { columns: [], rows: [] };
  const columns = nonEmpty[0].map((c, i) => c.trim() || `column_${i + 1}`);
  const rows = nonEmpty.slice(1).map((rec) => {
    const row: Row = {};
    columns.forEach((c, i) => {
      const raw = (rec[i] ?? '').trim();
      const n = Number(raw);
      row[c] = raw !== '' && Number.isFinite(n) ? n : raw;
    });
    return row;
  });
  return { columns, rows };
}
