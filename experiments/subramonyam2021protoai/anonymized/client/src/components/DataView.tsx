// Process 4: (r2) -> [human specify] -> (r2 + r12)
import { useState, type Dispatch } from "react";
import Papa from "papaparse";
import type { Row, Table } from "../../../shared/types.ts";
import type { Action, AppState } from "../state.ts";
import { SAMPLE_DATASET } from "../sample.ts";
import DataTable from "./DataTable.tsx";
import DataDictionary from "./DataDictionary.tsx";

function parseCsv(text: string): Table {
  const res = Papa.parse<Record<string, string>>(text.trim(), { header: true, skipEmptyLines: true, dynamicTyping: true });
  if (res.errors.length && !res.data.length) throw new Error(res.errors[0].message);
  const columns = (res.meta.fields ?? []).filter((c) => c.trim() !== "");
  if (!columns.length) throw new Error("No header row found.");
  const rows: Row[] = res.data.map((d) => {
    const r: Row = {};
    for (const c of columns) {
      const v = (d as any)[c];
      r[c] = v === undefined || v === "" ? null : typeof v === "number" ? v : String(v);
    }
    return r;
  });
  return { columns, rows };
}

export default function DataView({ state, dispatch, onNext }: { state: AppState; dispatch: Dispatch<Action>; onNext: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [paste, setPaste] = useState("");
  const confirmReplace = () => !state.evaluated.length || confirm("Loading a new dataset clears evaluations, the dashboard and notes. Continue?");

  const load = (name: string, fn: () => Table) => {
    try {
      const table = fn();
      if (!table.rows.length) throw new Error("The table has no rows.");
      if (!confirmReplace()) return;
      dispatch({ type: "loadDataset", name, table });
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <div className="page">
      <section className="card">
        <h2>Dataset <code>r2</code></h2>
        <p className="muted">Load the table you want to evaluate. CSV with a header row.</p>
        <div className="row gap">
          <label className="button">
            Upload CSV…
            <input
              type="file"
              accept=".csv,text/csv"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) {
                  const text = await f.text();
                  load(f.name, () => parseCsv(text));
                }
                e.target.value = "";
              }}
            />
          </label>
          <button onClick={() => load("sample: product reviews", () => SAMPLE_DATASET)}>Use sample (product reviews)</button>
        </div>
        <details>
          <summary>…or paste CSV</summary>
          <textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"id,text\n1,hello world"} />
          <button disabled={!paste.trim()} onClick={() => load("pasted CSV", () => parseCsv(paste))}>Load pasted CSV</button>
        </details>
        {error && <div className="error">{error}</div>}
      </section>

      {state.dataset && (
        <>
          <section className="card">
            <div className="row between">
              <h3>
                {state.datasetName} <span className="muted">· {state.dataset.rows.length} rows × {state.dataset.columns.length} columns</span>
              </h3>
              <button className="primary" onClick={onNext}>Continue to Evaluate →</button>
            </div>
            <DataTable table={state.dataset} maxHeight={320} />
          </section>
          <section className="card">
            <h2>Data dictionary <code>r12</code></h2>
            <p className="muted">Describe each column: its type and what it means. Exported as its own table.</p>
            <DataDictionary entries={state.dictionary} onChange={(d) => dispatch({ type: "setDictionary", dictionary: d })} />
          </section>
        </>
      )}
    </div>
  );
}
