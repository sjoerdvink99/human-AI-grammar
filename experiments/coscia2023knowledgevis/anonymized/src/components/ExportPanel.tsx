// Process 6: [human specify] r17 (export kind) -> [tool_1 compose] r18 (export table).
import { useMemo, useState } from "react";
import { EXPORT_KINDS, type Assessment, type ExportKind, type Prediction } from "../../shared/types";
import { composeExport, toCSV } from "../../shared/tool1";

const KIND_LABELS: Record<ExportKind, string> = {
  full: "Annotated table",
  summary: "Per-label summary",
  disagreements: "Disagreements only",
};

export function ExportPanel({ predictions, assessments }: { predictions: Prediction[]; assessments: Assessment[] }) {
  const [kind, setKind] = useState<ExportKind>("full"); // r17
  const table = useMemo(() => composeExport(predictions, assessments, kind), [predictions, assessments, kind]); // r18

  function download() {
    const blob = new Blob([toCSV(table)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `annotations-${kind}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <section className="panel">
      <h3>
        Export <span className="rid">r17 → r18</span>
      </h3>
      <div className="row gap">
        <div className="segmented">
          {EXPORT_KINDS.map((k) => (
            <button key={k} className={k === kind ? "on" : ""} onClick={() => setKind(k)}>
              {KIND_LABELS[k]}
            </button>
          ))}
        </div>
        <button className="primary" onClick={download} disabled={table.rows.length === 0}>
          Download CSV ({table.rows.length} rows)
        </button>
      </div>
      <div className="tablewrap small">
        <table>
          <thead>
            <tr>
              {table.columns.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.slice(0, 8).map((r, i) => (
              <tr key={i}>
                {table.columns.map((c) => (
                  <td key={c}>{r[c]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {table.rows.length > 8 && <p className="muted">… {table.rows.length - 8} more rows in the download</p>}
      </div>
    </section>
  );
}
