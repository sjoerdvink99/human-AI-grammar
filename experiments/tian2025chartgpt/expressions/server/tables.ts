// (table: artifact tabular) storage and tool_2 extract -> (table_context: artifact record)
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import Papa from 'papaparse';
import type { ColumnContext, FieldType, Row, Table, TableContext } from '../shared/types.ts';

const BUNDLED = join(process.cwd(), 'data', 'tables');
const UPLOADS = join(process.cwd(), 'data', 'runtime', 'tables');
mkdirSync(UPLOADS, { recursive: true });

export function parseCsv(name: string, text: string): Table {
  const res = Papa.parse<Row>(text.trim(), { header: true, dynamicTyping: true, skipEmptyLines: true });
  if (!res.meta.fields?.length) throw new Error('CSV has no header row');
  const columns = res.meta.fields.map((f) => f.trim()).filter(Boolean);
  return { name, columns, rows: res.data.slice(0, 20_000) };
}

export function listTables(): string[] {
  const names = new Set<string>();
  for (const dir of [BUNDLED, UPLOADS]) if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.endsWith('.csv')) names.add(f.slice(0, -4));
  return [...names].sort();
}

export function loadTable(name: string): Table {
  const safe = name.replace(/[^\w-]/g, '');
  for (const dir of [UPLOADS, BUNDLED]) {
    const p = join(dir, `${safe}.csv`);
    if (existsSync(p)) return parseCsv(safe, readFileSync(p, 'utf8'));
  }
  throw new Error(`table "${name}" not found`);
}

export function saveUpload(name: string, text: string): Table {
  const safe = name.replace(/\.csv$/i, '').replace(/[^\w-]/g, '_').slice(0, 60) || 'upload';
  const table = parseCsv(safe, text);
  writeFileSync(join(UPLOADS, `${safe}.csv`), text);
  return table;
}

const DATE_RE = /^\d{4}-\d{2}(-\d{2})?([T ][\d:.]+Z?)?$/;

function inferType(values: unknown[]): FieldType {
  const present = values.filter((v) => v !== null && v !== undefined && v !== '');
  if (present.length === 0) return 'nominal';
  if (present.every((v) => typeof v === 'string' && DATE_RE.test(v))) return 'temporal';
  if (present.every((v) => typeof v === 'number')) {
    const distinct = new Set(present).size;
    // small integer codes such as years/cylinders stay quantitative unless clearly categorical
    return distinct <= 2 ? 'nominal' : 'quantitative';
  }
  return 'nominal';
}

/** tool_2 extract: table -> table_context */
export function extractTableContext(table: Table): TableContext {
  const columns: ColumnContext[] = table.columns.map((name) => {
    const values = table.rows.map((r) => r[name]);
    const type = inferType(values);
    const distinctVals = [...new Set(values.filter((v) => v !== null && v !== undefined))] as (string | number)[];
    const col: ColumnContext = { name, type, distinct: distinctVals.length, samples: distinctVals.slice(0, type === 'nominal' ? 12 : 5) };
    if (type === 'quantitative' || type === 'temporal') {
      const sorted = [...distinctVals].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      col.min = sorted[0];
      col.max = sorted[sorted.length - 1];
    }
    return col;
  });
  return { name: table.name, rowCount: table.rows.length, columns };
}
