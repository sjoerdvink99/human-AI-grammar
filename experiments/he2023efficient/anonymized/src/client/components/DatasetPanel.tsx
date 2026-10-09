// Shows r1 (dataset, tabular) together with r2 (predictions, numeric) and handles loading data.
import Papa from "papaparse";
import { useMemo, useState } from "react";
import type { Dataset, Predictions } from "../../shared/types.ts";
import { argmax, classesOf, entropy, normaliseProbs, predictedClass, uniformPredictions } from "../../shared/tools.ts";
import { classColor } from "../colors.ts";

const MAX_ROWS = 500;

export function parseCsv(name: string, text: string): { dataset: Dataset; predictions: Predictions; warning?: string } {
  const parsed = Papa.parse<Record<string, string>>(text.trim(), { header: true, skipEmptyLines: true });
  const cols = parsed.meta.fields ?? [];
  const probCols = cols.filter((c) => c.startsWith("p_"));
  const special = new Set(["id", "label", ...probCols]);
  const data = parsed.data.slice(0, MAX_ROWS);
  const features = cols.filter((c) => !special.has(c) && data.every((r) => r[c] !== "" && isFinite(Number(r[c]))));
  if (features.length < 2) throw new Error("Need at least two numeric feature columns.");
  const rows = data.map((r, i) => ({
    id: r.id?.trim() || `r${i + 1}`,
    values: Object.fromEntries(features.map((f) => [f, Number(r[f])])),
    label: r.label?.trim() || null,
  }));
  const dataset: Dataset = { name, features, rows };
  let predictions: Predictions;
  if (probCols.length >= 2) {
    const classes = probCols.map((c) => c.slice(2));
    const probs: Record<string, number[]> = {};
    data.forEach((r, i) => {
      probs[rows[i].id] = normaliseProbs(probCols.map((c) => Number(r[c])), classes.length) ?? classes.map(() => 1 / classes.length);
    });
    predictions = { classes, probs, version: 0 };
  } else {
    predictions = uniformPredictions(dataset, classesOf(dataset));
  }
  const warning = parsed.data.length > MAX_ROWS ? `Only the first ${MAX_ROWS} rows were loaded.` : undefined;
  return { dataset, predictions, warning };
}

export function toCsv(dataset: Dataset, predictions: Predictions): string {
  return Papa.unparse(
    dataset.rows.map((r) => ({
      id: r.id,
      ...r.values,
      label: r.label ?? "",
      ...Object.fromEntries(predictions.classes.map((c, i) => [`p_${c}`, (predictions.probs[r.id]?.[i] ?? 0).toFixed(4)])),
    })),
  );
}

export function DatasetPanel(props: {
  dataset: Dataset;
  predictions: Predictions;
  selectedIds: Set<string>;
  onLoad: (d: Dataset, p: Predictions) => void;
  disabled: boolean;
}) {
  const { dataset, predictions, selectedIds } = props;
  const [error, setError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const stats = useMemo(() => {
    const labelled = dataset.rows.filter((r) => r.label).length;
    const byPred: Record<string, number> = Object.fromEntries(predictions.classes.map((c) => [c, 0]));
    let ent = 0, undecided = 0;
    for (const r of dataset.rows) {
      const p = predictions.probs[r.id];
      const c = predictedClass(p, predictions.classes);
      if (c) byPred[c]++;
      else undecided++;
      if (p?.length) ent += entropy(p);
    }
    return { labelled, byPred, undecided, meanEnt: ent / dataset.rows.length };
  }, [dataset, predictions]);

  const rows = useMemo(() => {
    const sel = dataset.rows.filter((r) => selectedIds.has(r.id));
    const rest = dataset.rows.filter((r) => !selectedIds.has(r.id));
    return [...sel, ...rest].slice(0, showAll ? undefined : 12);
  }, [dataset, selectedIds, showAll]);

  const upload = async (file: File) => {
    try {
      const { dataset: d, predictions: p, warning } = parseCsv(file.name, await file.text());
      setError(warning ?? null);
      props.onLoad(d, p);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const download = () => {
    const blob = new Blob([toCsv(dataset, predictions)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = dataset.name.replace(/\W+/g, "_") + "_labelled.csv";
    a.click();
  };

  const max = Math.max(1, ...Object.values(stats.byPred));
  return (
    <section className="panel">
      <h2>
        Dataset <span className="rep">r1 · tabular</span> + Model output <span className="rep">r2 · numeric</span>
      </h2>
      <div className="row gap">
        <strong>{dataset.name}</strong>
        <span className="muted">
          {dataset.rows.length} rows · {dataset.features.length} features · {stats.labelled} labelled
        </span>
      </div>
      <div className="row gap small">
        <label className={`button ghost ${props.disabled ? "disabled" : ""}`}>
          Upload CSV
          <input type="file" accept=".csv,text/csv" hidden disabled={props.disabled} onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </label>
        <button className="ghost" onClick={download}>Export CSV</button>
      </div>
      {error && <div className="warn">{error}</div>}

      <div className="subhead">Predicted classes (model v{predictions.version}) · mean uncertainty {(stats.meanEnt * 100).toFixed(0)}%</div>
      {predictions.classes.length === 0 && <div className="muted small">No classes yet — label some points to define them.</div>}
      {predictions.classes.map((c) => (
        <div key={c} className="bar-row">
          <span className="swatch" style={{ background: classColor(c, predictions.classes) }} />
          <span className="bar-label">{c}</span>
          <span className="bar"><span style={{ width: `${(stats.byPred[c] / max) * 100}%`, background: classColor(c, predictions.classes) }} /></span>
          <span className="bar-value">{stats.byPred[c]}</span>
        </div>
      ))}

      {stats.undecided > 0 && <div className="muted small">{stats.undecided} rows undecided (no prediction yet)</div>}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>id</th>
              {dataset.features.map((f) => <th key={f}>{f}</th>)}
              <th>label</th>
              <th>predicted</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const p = predictions.probs[r.id] ?? [];
              const k = predictedClass(p, predictions.classes) ? argmax(p) : -1;
              return (
                <tr key={r.id} className={selectedIds.has(r.id) ? "sel" : ""}>
                  <td>{r.id}</td>
                  {dataset.features.map((f) => <td key={f} className="num">{r.values[f]}</td>)}
                  <td>{r.label ?? <span className="muted">—</span>}</td>
                  <td>
                    {k >= 0 && (
                      <>
                        <span className="swatch" style={{ background: classColor(predictions.classes[k], predictions.classes) }} />
                        {predictions.classes[k]} <span className="muted">{(p[k] * 100).toFixed(0)}%</span>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button className="link" onClick={() => setShowAll(!showAll)}>{showAll ? "Show fewer rows" : `Show all ${dataset.rows.length} rows`}</button>
    </section>
  );
}
