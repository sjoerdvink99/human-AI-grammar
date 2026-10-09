import type { Cell, ColumnContext, ColumnType, Table, TableContext } from './types.ts';

const DATE_RE = /^\d{4}-\d{2}(-\d{2})?([T ]\d{2}:\d{2}(:\d{2})?)?$/;

export function inferType(values: Cell[]): ColumnType {
  const present = values.filter((v) => v !== null && v !== '');
  if (present.length === 0) return 'nominal';
  if (present.every((v) => typeof v === 'number')) {
    const distinct = new Set(present).size;
    // year-like integer columns are still quantitative; low-cardinality codes too
    return distinct <= 2 && present.length > 10 ? 'nominal' : 'quantitative';
  }
  if (present.every((v) => typeof v === 'string' && DATE_RE.test(v))) return 'temporal';
  return 'nominal';
}

/** tool_2 extract: table_1 -> table_context_1 */
export function extractTableContext(table: Table): TableContext {
  const columns: ColumnContext[] = table.columns.map((name) => {
    const values = table.rows.map((r) => r[name] ?? null);
    const type = inferType(values);
    const present = values.filter((v): v is string | number => v !== null && v !== '');
    const distinctValues = [...new Set(present)];
    const ctx: ColumnContext = { name, type, distinct: distinctValues.length, samples: [] };
    if (type === 'quantitative') {
      const nums = present as number[];
      ctx.min = Math.min(...nums);
      ctx.max = Math.max(...nums);
      ctx.samples = distinctValues.slice(0, 5);
    } else if (type === 'temporal') {
      const sorted = (present as string[]).slice().sort();
      ctx.min = sorted[0];
      ctx.max = sorted[sorted.length - 1];
      ctx.samples = distinctValues.slice(0, 3);
    } else {
      ctx.samples = distinctValues.slice(0, 12);
    }
    return ctx;
  });
  return { tableId: table.id, tableName: table.name, rowCount: table.rows.length, columns };
}

/** Parse CSV text into a Table, converting numeric cells. */
export function rowsToTable(id: string, name: string, columns: string[], raw: Record<string, unknown>[]): Table {
  const rows = raw.map((r) => {
    const out: Record<string, Cell> = {};
    for (const c of columns) {
      const v = r[c];
      if (v === undefined || v === null || v === '') out[c] = null;
      else if (typeof v === 'number') out[c] = v;
      else {
        const s = String(v).trim();
        out[c] = s !== '' && !isNaN(Number(s)) && !DATE_RE.test(s) ? Number(s) : s;
      }
    }
    return out;
  });
  return { id, name, columns, rows };
}

export function describeContext(ctx: TableContext): string {
  const lines = ctx.columns.map((c) => {
    const range = c.min !== undefined ? ` range=[${c.min}, ${c.max}]` : '';
    return `- ${c.name} (${c.type}, ${c.distinct} distinct${range}) e.g. ${c.samples.map((s) => JSON.stringify(s)).join(', ')}`;
  });
  return `Table "${ctx.tableName}" with ${ctx.rowCount} rows and columns:\n${lines.join('\n')}`;
}
