// r2: the dataset as a table. Highlighted columns are those linked to / matched for the current focus.
import { useMemo, useState } from "react";
import type { Dataset } from "../../shared/types";
import { parseCsv } from "../state";

interface Props {
  dataset: Dataset | null;
  highlight: string[];
  extraColumn?: { name: string; values: (string | number | boolean | null)[] };
  onLoad: (d: Dataset) => void;
}

export function DataTable({ dataset, highlight, extraColumn, onLoad }: Props) {
  const [limit, setLimit] = useState(50);
  const hl = useMemo(() => new Set(highlight), [highlight]);
  const [err, setErr] = useState("");

  return (
    <div className="table-wrap">
      <div className="table-head">
        <strong>Dataset (r2): {dataset?.name ?? "none"}</strong>
        {dataset && (
          <span className="small">
            {dataset.rows.length} rows × {dataset.columns.length} columns
          </span>
        )}
        <label className="file-btn">
          Load CSV…
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                onLoad(parseCsv(f.name, await f.text()));
                setErr("");
              } catch (x) {
                setErr((x as Error).message);
              }
            }}
          />
        </label>
        {err && <span className="error">{err}</span>}
      </div>
      {dataset && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {extraColumn && <th className="extra">{extraColumn.name}</th>}
                {dataset.columns.map((c) => (
                  <th key={c} className={hl.has(c) ? "hl" : ""}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dataset.rows.slice(0, limit).map((r, i) => (
                <tr key={i}>
                  {extraColumn && <td className="extra">{fmt(extraColumn.values[i])}</td>}
                  {r.map((v, j) => (
                    <td key={j} className={hl.has(dataset.columns[j]) ? "hl" : ""}>
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {limit < dataset.rows.length && (
            <button className="link-btn" onClick={() => setLimit(limit + 100)}>
              Show more rows
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function fmt(v: string | number | boolean | null | undefined) {
  if (v === null || v === undefined) return "—";
  if (typeof v === "number") return Number.isInteger(v) ? v : v.toFixed(3);
  return String(v);
}
