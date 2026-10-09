// Process 1: (r1: artifact tabular) -> [model train] -> (r2: artifact numeric)
import { useEffect, useMemo, useState } from 'react';
import { CLASSES, FEATURE_NAMES, ModelParams, TrainingRow } from '../shared/types';
import { parseCsv, toCsv } from '../shared/csv';
import { api } from './api';
import { CLASS_COLORS } from './colors';

export function ModelPanel({ model, onTrained }: { model: ModelParams | null; onTrained: (m: ModelParams) => void }) {
  const [rows, setRows] = useState<TrainingRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getTraining().then((t) => setRows(t.trim() ? parseCsv(t) : []));
  }, []);

  const save = async (next: TrainingRow[]) => {
    await api.putTraining(toCsv(next));
    setDirty(false);
  };

  const train = async () => {
    setBusy(true);
    setError(null);
    try {
      if (dirty) await save(rows);
      onTrained(await api.train());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const setCell = (i: number, f: number, v: string) => {
    const next = rows.map((r, j) => (j === i ? { ...r, features: r.features.map((x, k) => (k === f ? Number(v) : x)) } : r));
    setRows(next);
    setDirty(true);
  };
  const setLabel = (i: number, label: TrainingRow['label']) => {
    setRows(rows.map((r, j) => (j === i ? { ...r, label } : r)));
    setDirty(true);
  };

  return (
    <div className="model-panel">
      <section className="card">
        <header>
          <h2>Training table <code>r1</code></h2>
          <span className="muted">{rows.length} rows · edit cells or upload a CSV ({[...FEATURE_NAMES, 'label'].join(', ')})</span>
          <span className="grow" />
          <label className="filebtn">
            Upload CSV
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const next = parseCsv(await f.text());
                  setRows(next);
                  await save(next);
                  setError(null);
                } catch (err) {
                  setError((err as Error).message);
                }
                e.target.value = '';
              }}
            />
          </label>
          <a className="btnlink" href={`data:text/csv;charset=utf-8,${encodeURIComponent(toCsv(rows))}`} download="training.csv">Download CSV</a>
          {dirty && <button onClick={() => save(rows)}>Save edits</button>}
        </header>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                {FEATURE_NAMES.map((f) => <th key={f}>{f}</th>)}
                <th>label</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="muted">{i + 1}</td>
                  {r.features.map((v, f) => (
                    <td key={f}><input className="cell" type="number" step="0.001" value={v} onChange={(e) => setCell(i, f, e.target.value)} /></td>
                  ))}
                  <td>
                    <select value={r.label} onChange={(e) => setLabel(i, e.target.value as TrainingRow['label'])} style={{ color: CLASS_COLORS[r.label] }}>
                      {CLASSES.map((c) => <option key={c}>{c}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card">
        <header>
          <h2>Trained parameters <code>r2</code></h2>
          <span className="muted">{model ? `trained ${new Date(model.trainedAt).toLocaleString()} on ${model.rows} rows` : 'not trained yet'}</span>
          <span className="grow" />
          <button className="primary" disabled={busy || rows.length === 0} onClick={train}>
            {busy ? 'Training…' : model ? 'Retrain model' : 'Train model'}
          </button>
        </header>
        {busy && <div className="progress">The model is fitting class prototypes from the table (this can take a minute)…</div>}
        {error && <div className="error">{error}</div>}
        {model && <ParamsChart model={model} rows={rows} />}
      </section>
    </div>
  );
}

/** r2 shown as per-feature mean ± std bars, one row per class. */
function ParamsChart({ model, rows }: { model: ModelParams; rows: TrainingRow[] }) {
  const ranges = useMemo(
    () =>
      FEATURE_NAMES.map((_, f) => {
        const vals = [
          ...rows.map((r) => r.features[f]),
          ...CLASSES.flatMap((c) => [model.means[c][f] - model.stds[c][f], model.means[c][f] + model.stds[c][f]]),
        ];
        const lo = Math.min(...vals);
        const hi = Math.max(...vals);
        return [lo, hi === lo ? lo + 1 : hi];
      }),
    [model, rows],
  );
  return (
    <div className="params">
      <div className="params-row head">
        <div />
        {FEATURE_NAMES.map((f) => <div key={f}>{f}</div>)}
        <div>prior</div>
      </div>
      {CLASSES.map((c) => (
        <div className="params-row" key={c}>
          <div className="cls" style={{ color: CLASS_COLORS[c] }}>{c}</div>
          {FEATURE_NAMES.map((f, i) => {
            const [lo, hi] = ranges[i];
            const pct = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100))}%`;
            const m = model.means[c][i];
            const s = model.stds[c][i];
            return (
              <div className="track" key={f} title={`${c} · ${f}: mean ${m.toFixed(3)} ± ${s.toFixed(3)}`}>
                <div className="band" style={{ left: pct(m - s), width: `calc(${pct(m + s)} - ${pct(m - s)})`, background: CLASS_COLORS[c] }} />
                <div className="mean" style={{ left: pct(m), background: CLASS_COLORS[c] }} />
                <span className="val">{m.toFixed(2)}</span>
              </div>
            );
          })}
          <div className="val">{(model.priors[c] * 100).toFixed(0)}%</div>
        </div>
      ))}
      <p className="muted small">Bar = mean ± one standard deviation, scaled per feature column.</p>
    </div>
  );
}
