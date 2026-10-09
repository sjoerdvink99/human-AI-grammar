import type { Row } from "../../../shared/types";

/** r6: the dataset as a table (first 100 rows). */
export function DataTable({ rows }: { rows: Row[] }) {
  const cols = rows.length ? Object.keys(rows[0]) : [];
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {rows.slice(0, 100).map((r, i) => (
            <tr key={i}>{cols.map((c) => <td key={c}>{r[c] ?? ""}</td>)}</tr>
          ))}
        </tbody>
      </table>
      {rows.length > 100 && <p className="muted small">Showing 100 of {rows.length} rows.</p>}
    </div>
  );
}
