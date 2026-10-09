import type { DataTable } from '../lib/types.ts';

export function DataGrid({ table, max, flagged }: { table: DataTable; max?: number; flagged?: (row: number, col: string) => boolean }) {
  const rows = max ? table.rows.slice(-max) : table.rows;
  const offset = table.rows.length - rows.length;
  return (
    <div className="grid-wrap">
      <table className="grid">
        <thead>
          <tr><th>#</th>{table.columns.map((c) => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="dim">{offset + i + 1}</td>
              {table.columns.map((c) => (
                <td key={c} className={flagged?.(offset + i, c) ? 'flag' : ''}>{r[c] ?? ''}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
