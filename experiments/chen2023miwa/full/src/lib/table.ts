// scraped_data: building the output table from a stream of values.
// A new row starts when a column already filled in the current row is written again;
// input-data values are "context" columns that are carried into the new row.
import type { DataTable } from './types.ts';

export class TableBuilder {
  columns: string[] = [];
  rows: Record<string, string>[] = [];
  private context = new Set<string>();

  add(column: string, value: string, isContext = false): void {
    if (!this.columns.includes(column)) this.columns.push(column);
    if (isContext) this.context.add(column);
    let cur = this.rows.at(-1);
    if (!cur || column in cur) {
      const carried: Record<string, string> = {};
      if (cur && !isContext) for (const c of this.context) if (c in cur) carried[c] = cur[c]!;
      cur = carried;
      this.rows.push(cur);
    }
    cur[column] = value;
  }

  table(): DataTable {
    return { columns: [...this.columns], rows: this.rows.map((r) => ({ ...r })) };
  }
}

export const inputColumnName = (column: string) => `${column} (input)`;

export function tableToCsv(t: DataTable): string {
  const q = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [t.columns.map(q).join(','), ...t.rows.map((r) => t.columns.map((c) => q(r[c] ?? '')).join(','))].join('\n');
}
