// Process 1 inputs and the [human modify] loop: edit r1 (dataset), r2 (model), r3 (codebook), then run again.
import Papa from "papaparse";
import { MODEL_CHOICES, type Codebook, type Dataset, type ModelChoice } from "../../shared/types";
import { SAMPLE_CODEBOOK, SAMPLE_DATASET } from "../sample";

interface Props {
  dataset: Dataset;
  setDataset: (d: Dataset) => void;
  model: ModelChoice;
  setModel: (m: ModelChoice) => void;
  codebook: Codebook;
  setCodebook: (c: Codebook) => void;
  onRun: () => void;
  running: boolean;
  progress: { done: number; total: number } | null;
  hasRun: boolean;
  error: string | null;
}

export function SetupPanel(p: Props) {
  const { dataset, codebook } = p;

  function upload(file: File) {
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (res) => {
        const columns = (res.meta.fields ?? []).filter(Boolean);
        const rows = res.data.map((r) => Object.fromEntries(columns.map((c) => [c, String(r[c] ?? "")])));
        p.setDataset({ columns, rows });
        const textColumn =
          columns.find((c) => /text|review|comment|content|body|message/i.test(c)) ??
          columns.reduce((best, c) => (avgLen(rows, c) > avgLen(rows, best) ? c : best), columns[0] ?? "");
        const goldColumn = columns.find((c) => /label|gold|reference|category|class/i.test(c) && c !== textColumn) ?? "";
        p.setCodebook({ ...codebook, textColumn, goldColumn });
      },
    });
  }

  function editCell(i: number, col: string, value: string) {
    const rows = dataset.rows.slice();
    rows[i] = { ...rows[i], [col]: value };
    p.setDataset({ ...dataset, rows });
  }

  function removeRow(i: number) {
    p.setDataset({ ...dataset, rows: dataset.rows.filter((_, j) => j !== i) });
  }

  function addRow() {
    p.setDataset({ ...dataset, rows: [...dataset.rows, Object.fromEntries(dataset.columns.map((c) => [c, ""]))] });
  }

  function setLabel(i: number, field: "name" | "definition", value: string) {
    const labels = codebook.labels.slice();
    labels[i] = { ...labels[i], [field]: value };
    p.setCodebook({ ...codebook, labels });
  }

  return (
    <aside className="setup">
      <h2>1 · Dataset <span className="rid">r1</span></h2>
      <div className="row gap">
        <label className="button">
          Upload CSV
          <input type="file" accept=".csv,text/csv" hidden onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>
        <button
          onClick={() => {
            p.setDataset(SAMPLE_DATASET);
            p.setCodebook(SAMPLE_CODEBOOK);
          }}
        >
          Load sample
        </button>
        <span className="muted">{dataset.rows.length} rows</span>
      </div>
      {dataset.columns.length > 0 && (
        <div className="datagrid">
          <table>
            <thead>
              <tr>
                <th>#</th>
                {dataset.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {dataset.rows.map((row, i) => (
                <tr key={i}>
                  <td className="muted">{i + 1}</td>
                  {dataset.columns.map((c) => (
                    <td key={c}>
                      <input value={row[c] ?? ""} onChange={(e) => editCell(i, c, e.target.value)} title={row[c]} />
                    </td>
                  ))}
                  <td>
                    <button className="icon" title="Remove row" onClick={() => removeRow(i)}>
                      ×
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="link" onClick={addRow}>
            + add row
          </button>
        </div>
      )}

      <h2>2 · Model <span className="rid">r2</span></h2>
      <div className="segmented">
        {MODEL_CHOICES.map((m) => (
          <button key={m} className={m === p.model ? "on" : ""} onClick={() => p.setModel(m)}>
            {m}
          </button>
        ))}
      </div>

      <h2>3 · Codebook <span className="rid">r3</span></h2>
      <label className="field">
        Task
        <textarea rows={3} value={codebook.task} onChange={(e) => p.setCodebook({ ...codebook, task: e.target.value })} />
      </label>
      <div className="row gap">
        <label className="field grow">
          Text column
          <select value={codebook.textColumn} onChange={(e) => p.setCodebook({ ...codebook, textColumn: e.target.value })}>
            <option value="">—</option>
            {dataset.columns.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label className="field grow">
          Reference labels (optional)
          <select value={codebook.goldColumn} onChange={(e) => p.setCodebook({ ...codebook, goldColumn: e.target.value })}>
            <option value="">none</option>
            {dataset.columns.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="labels">
        {codebook.labels.map((l, i) => (
          <div className="labelrow" key={i}>
            <input className="labelname" placeholder="label" value={l.name} onChange={(e) => setLabel(i, "name", e.target.value)} />
            <input placeholder="definition" value={l.definition} onChange={(e) => setLabel(i, "definition", e.target.value)} />
            <button
              className="icon"
              title="Remove label"
              onClick={() => p.setCodebook({ ...codebook, labels: codebook.labels.filter((_, j) => j !== i) })}
            >
              ×
            </button>
          </div>
        ))}
        <button className="link" onClick={() => p.setCodebook({ ...codebook, labels: [...codebook.labels, { name: "", definition: "" }] })}>
          + add label
        </button>
      </div>

      <button className="primary run" disabled={p.running} onClick={p.onRun}>
        {p.running ? "Annotating…" : p.hasRun ? "Run again" : "Annotate with model"}
      </button>
      {p.progress && p.running && (
        <div className="progress">
          <div style={{ width: `${(100 * p.progress.done) / Math.max(1, p.progress.total)}%` }} />
          <span>
            {p.progress.done} / {p.progress.total} rows
          </span>
        </div>
      )}
      {p.error && <p className="error">{p.error}</p>}
    </aside>
  );
}

function avgLen(rows: Record<string, string>[], col: string): number {
  if (!col) return 0;
  return rows.reduce((s, r) => s + (r[col]?.length ?? 0), 0) / (rows.length || 1);
}
