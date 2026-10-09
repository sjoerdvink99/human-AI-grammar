import type { Row } from "../../../shared/types";

export function DataTable({ columns, rows, limit = 100 }: { columns: string[]; rows: Row[]; limit?: number }) {
  const cols = columns.length ? columns : Object.keys(rows[0] ?? {});
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr>
        </thead>
        <tbody>
          {rows.slice(0, limit).map((r, i) => (
            <tr key={i}>{cols.map((c) => <td key={c}>{r[c] === null || r[c] === undefined ? "" : String(r[c])}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <div className="muted small">{rows.length > limit ? `showing ${limit} of ${rows.length} rows` : `${rows.length} rows`}</div>
    </div>
  );
}
