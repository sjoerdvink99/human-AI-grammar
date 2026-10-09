import { useState } from "react";
import type { Cell, Table } from "../../../shared/types.ts";

interface Props {
  table: Table;
  /** columns to highlight, with a short badge text */
  badges?: Record<string, string>;
  highlight?: string[];
  onHeaderClick?: (column: string) => void;
  editable?: boolean;
  onCellEdit?: (rowIndex: number, column: string, value: Cell) => void;
  onDeleteRow?: (rowIndex: number) => void;
  pageSize?: number;
  maxHeight?: number;
}

export default function DataTable({ table, badges = {}, highlight = [], onHeaderClick, editable, onCellEdit, onDeleteRow, pageSize = 50, maxHeight = 420 }: Props) {
  const [limit, setLimit] = useState(pageSize);
  const rows = table.rows.slice(0, limit);
  return (
    <div className="table-wrap" style={{ maxHeight }}>
      <table className="data-table">
        <thead>
          <tr>
            <th className="rownum">#</th>
            {table.columns.map((c) => (
              <th
                key={c}
                className={`${highlight.includes(c) ? "hl" : ""} ${onHeaderClick ? "clickable" : ""}`}
                onClick={onHeaderClick ? () => onHeaderClick(c) : undefined}
                title={onHeaderClick ? "Click to select this field" : undefined}
              >
                {c}
                {badges[c] && <span className="badge">{badges[c]}</span>}
              </th>
            ))}
            {onDeleteRow && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              <td className="rownum">{i + 1}</td>
              {table.columns.map((c) => (
                <td key={c} className={highlight.includes(c) ? "hl" : ""}>
                  {editable ? (
                    <input
                      value={r[c] === null || r[c] === undefined ? "" : String(r[c])}
                      onChange={(e) => {
                        const v = e.target.value;
                        onCellEdit?.(i, c, v === "" ? null : typeof r[c] === "number" && Number.isFinite(Number(v)) ? Number(v) : v);
                      }}
                    />
                  ) : r[c] === null || r[c] === undefined ? (
                    <span className="null">—</span>
                  ) : (
                    String(r[c])
                  )}
                </td>
              ))}
              {onDeleteRow && (
                <td>
                  <button className="icon" title="Remove row" onClick={() => onDeleteRow(i)}>×</button>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      {table.rows.length > limit && (
        <button className="ghost more" onClick={() => setLimit(limit + pageSize)}>
          Show more ({table.rows.length - limit} hidden)
        </button>
      )}
    </div>
  );
}
