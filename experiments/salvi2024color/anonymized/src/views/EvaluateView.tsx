import { useEffect, useMemo, useState } from 'react';
import { DistributionOverlay, Heatmap, ScoreBars, SeriesLegend } from '../components/Charts';
import { DataTable } from '../components/DataTable';
import { evaluate } from '../engine/evaluate';
import { exportTable, parseCSV, serialize } from '../engine/exportData';
import type { ExportConfig, Metrics, Table } from '../engine/types';
import type { AppState } from '../state';

/** Process 6: r7_4 + r12 → [tool evaluate] r13 → [tool translate] r14*, r15*, r16
 *  → [human specify] r17 → [tool translate] r18. */
export function EvaluateView({ app, goExplore }: { app: AppState; goExplore: () => void }) {
  const { working, reference, setReference, rounds, spec } = app;
  const synth = working[working.length - 1]?.table;
  const [paste, setPaste] = useState('');
  const [error, setError] = useState<string | null>(null);
  // r13
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  // r17
  const [config, setConfig] = useState<ExportConfig>({ format: 'csv', columns: synth?.columns ?? [], rowLimit: null, decimals: 2, includeIndex: false });
  // r18
  const [exported, setExported] = useState<Table | null>(null);

  useEffect(() => {
    if (synth) setConfig((c) => ({ ...c, columns: c.columns.length ? c.columns.filter((x) => synth.columns.includes(x)) : synth.columns }));
  }, [synth]);
  // results describe a specific pair of tables; clear them when either changes
  useEffect(() => {
    setMetrics(null);
    setExported(null);
  }, [synth, reference]);
  useEffect(() => setExported(null), [config]);

  const loadReference = (text: string, label: string) => {
    try {
      const t = parseCSV(text);
      if (!t.columns.length || !t.rows.length) throw new Error('The CSV has no rows.');
      setReference({ table: t, label });
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const sharedCols = useMemo(() => (synth && reference ? synth.columns.filter((c) => reference.table.columns.includes(c)) : []), [synth, reference]);

  if (!synth) {
    return (
      <section className="panel">
        <div className="empty">
          No working dataset to evaluate. <button className="link" onClick={goExplore}>Pick a variant first.</button>
        </div>
      </section>
    );
  }

  const run = () => reference && setMetrics(evaluate(synth, reference.table));
  const diff = metrics ? metrics.synthCorr.map((r, i) => r.map((v, j) => v - metrics.refCorr[i][j])) : [];

  const download = () => {
    if (!exported) return;
    const blob = new Blob([serialize(exported, config.format)], { type: config.format === 'csv' ? 'text/csv' : 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${spec.name || 'dataset'}.${config.format}`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="stack">
      <section className="panel">
        <h2>Reference dataset <span className="id">r12</span></h2>
        <div className="ref-sources">
          <label className="file">
            Upload CSV
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) loadReference(await f.text(), f.name);
              }}
            />
          </label>
          <button
            disabled={!rounds.length}
            title={rounds.length ? '' : 'Generate a dataset in “Specify & generate” first'}
            onClick={() => setReference({ table: rounds[rounds.length - 1].table, label: `dataset r3 (round ${rounds.length})` })}
          >
            Use the dataset from “Specify &amp; generate”
          </button>
          <details>
            <summary>Paste CSV</summary>
            <textarea rows={5} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder="age,income,spend,segment&#10;34,52.1,40.2,basic" />
            <button onClick={() => loadReference(paste, 'pasted CSV')} disabled={!paste.trim()}>Load</button>
          </details>
        </div>
        {error && <p className="warn">{error}</p>}
        {reference && (
          <p className="small">
            Loaded <strong>{reference.label}</strong>: {reference.table.rows.length} rows, columns {reference.table.columns.join(', ')}.{' '}
            {sharedCols.length ? <>Shared with the working dataset: {sharedCols.join(', ')}.</> : <span className="warn">No columns in common with the working dataset.</span>}
          </p>
        )}
        <button className="primary" disabled={!reference || !sharedCols.length} onClick={run}>Evaluate working dataset</button>
      </section>

      {metrics && (
        <section className="panel">
          <h2>
            Evaluation <span className="id">r13</span>
          </h2>
          <div className="kpis">
            <div className="kpi"><div className="kpi-v">{metrics.overall.toFixed(2)}</div><div className="muted small">overall fidelity (0–1)</div></div>
            <div className="kpi"><div className="kpi-v">{metrics.corrDiff.toFixed(3)}</div><div className="muted small">mean |Δ correlation|</div></div>
            <div className="kpi"><div className="kpi-v">{metrics.synthRows} / {metrics.refRows}</div><div className="muted small">rows synthetic / reference</div></div>
          </div>
          <h3>Per-column similarity <span className="id">r16</span></h3>
          <ScoreBars metrics={metrics.columns} />
          <h3>Distributions <span className="id">r14*</span></h3>
          <SeriesLegend />
          <div className="gallery">
            {metrics.columns.map((m) => <DistributionOverlay key={m.column} synth={synth} reference={reference!.table} metric={m} />)}
          </div>
          {metrics.numericColumns.length > 1 && (
            <>
              <h3>Correlations <span className="id">r15*</span></h3>
              <div className="gallery">
                <Heatmap title="synthetic" labels={metrics.numericColumns} matrix={metrics.synthCorr} />
                <Heatmap title="reference" labels={metrics.numericColumns} matrix={metrics.refCorr} />
                <Heatmap title="difference (synthetic − reference)" labels={metrics.numericColumns} matrix={diff} />
              </div>
            </>
          )}
        </section>
      )}

      {metrics && (
        <section className="panel">
          <h2>Export <span className="id">r17</span> → <span className="id">r18</span></h2>
          <div className="export-form">
            <fieldset>
              <legend>Columns</legend>
              {synth.columns.map((c) => (
                <label key={c} className="inline">
                  <input
                    type="checkbox"
                    checked={config.columns.includes(c)}
                    onChange={(e) =>
                      setConfig({ ...config, columns: e.target.checked ? synth.columns.filter((x) => x === c || config.columns.includes(x)) : config.columns.filter((x) => x !== c) })
                    }
                  />
                  {c}
                </label>
              ))}
            </fieldset>
            <label>
              Format
              <select value={config.format} onChange={(e) => setConfig({ ...config, format: e.target.value as 'csv' | 'json' })}>
                <option value="csv">CSV</option>
                <option value="json">JSON</option>
              </select>
            </label>
            <label>
              Row limit
              <input type="number" min={1} placeholder={`all (${synth.rows.length})`} value={config.rowLimit ?? ''} onChange={(e) => setConfig({ ...config, rowLimit: e.target.value ? Math.max(1, Number(e.target.value)) : null })} />
            </label>
            <label>
              Decimals
              <input type="number" min={0} max={6} value={config.decimals} onChange={(e) => setConfig({ ...config, decimals: Math.max(0, Math.min(6, Number(e.target.value) || 0)) })} />
            </label>
            <label className="inline">
              <input type="checkbox" checked={config.includeIndex} onChange={(e) => setConfig({ ...config, includeIndex: e.target.checked })} />
              include row index
            </label>
          </div>
          <div className="buttons">
            <button className="primary" disabled={!config.columns.length} onClick={() => setExported(exportTable(synth, config))}>Prepare export</button>
            {exported && <button onClick={download}>Download {config.format.toUpperCase()}</button>}
          </div>
          {exported && (
            <>
              <h3>Exported dataset <span className="id">r18</span></h3>
              <DataTable table={exported} pageSize={10} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
