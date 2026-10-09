import type { Cell, Table } from "../../shared/types";

/** Tabular view; editable when onChange is given (process 8 [human modify] on r16). */
export function DataTable({ table, maxRows = 500, onChange }: { table: Table; maxRows?: number; onChange?: (t: Table) => void }) {
  const setCell = (ri: number, col: string, raw: string) => {
    const v: Cell = raw.trim() !== "" && !isNaN(Number(raw)) ? Number(raw) : raw;
    onChange?.({ ...table, rows: table.rows.map((r, i) => (i === ri ? { ...r, [col]: v } : r)) });
  };
  return (
    <div className="table-wrap">
      <table className="grid data">
        <thead><tr>{table.columns.map((c) => <th key={c}>{c}</th>)}{onChange && <th />}</tr></thead>
        <tbody>
          {table.rows.slice(0, maxRows).map((r, i) => (
            <tr key={i}>
              {table.columns.map((c) => (
                <td key={c} className={typeof r[c] === "number" ? "num" : ""}>
                  {onChange ? <input value={r[c] ?? ""} onChange={(e) => setCell(i, c, e.target.value)} /> : String(r[c] ?? "")}
                </td>
              ))}
              {onChange && <td><button className="ghost" onClick={() => onChange({ ...table, rows: table.rows.filter((_, j) => j !== i) })}>✕</button></td>}
            </tr>
          ))}
        </tbody>
      </table>
      {onChange && <button onClick={() => onChange({ ...table, rows: [...table.rows, Object.fromEntries(table.columns.map((c) => [c, ""]))] })}>+ Row</button>}
      {table.rows.length > maxRows && <small className="muted">{table.rows.length - maxRows} more rows…</small>}
    </div>
  );
}
