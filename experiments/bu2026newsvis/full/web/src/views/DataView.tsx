// Process 5 (Match financial data automatically) and process 6 (Filter a supplied financial table).
import { useState } from 'react';
import { post } from '../api';
import { useProject, useTask } from '../store';
import type { Table } from '../../../shared/types';
import { Busy, Empty, ErrorBox } from './common';
import { SAMPLE_CSV } from '../samples';

export function DataTable({ table, max = 12 }: { table: Table; max?: number }) {
  return (
    <div className="table-wrap">
      <table className="grid data">
        <thead><tr>{table.columns.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {table.rows.slice(0, max).map((r, i) => (
            <tr key={i}>{table.columns.map((c) => <td key={c} className={typeof r[c] === 'number' ? 'num' : ''}>{String(r[c] ?? '')}</td>)}</tr>
          ))}
        </tbody>
      </table>
      {table.rows.length > max && <div className="small">… {table.rows.length - max} more rows</div>}
    </div>
  );
}

export function DataView() {
  const { project, update } = useProject();
  const { busy, error, run } = useTask();
  const [mode, setMode] = useState<'edgar' | 'upload'>(project.uploadedTable ? 'upload' : 'edgar');
  const [missing, setMissing] = useState<string[]>([]);
  const { script, timeRange, uploadedTable, chartData } = project;
  if (!script) return <Empty>Construct the narrative script first (Narrative tab).</Empty>;
  const financialClips = script.clips.filter((c) => c.attribute !== 'non-financial');

  function assignToClips(byAttr: Record<string, Table>) {
    const out: Record<string, Table> = {};
    for (const c of financialClips) if (byAttr[c.attribute]) out[c.id] = byAttr[c.attribute];
    setMissing(financialClips.filter((c) => !byAttr[c.attribute]).map((c) => c.attribute));
    // chart_data_1; charts depending on old data are reset
    update(() => ({ chartDataOriginal: out, chartData: out, charts: {}, animations: {}, annotationLayouts: {} }));
  }

  // [tool_2 match]
  const retrieve = () =>
    run('tool_2 match — retrieving figures from SEC EDGAR…', async () => {
      const r = await post<{ data: Record<string, Table>; missing: string[] }>('/api/data/edgar', { script, timeRange });
      assignToClips(r.data);
    });

  // [model_1 select]
  const filter = () =>
    run('model_1 select — choosing relevant rows and columns…', async () => {
      const r = await post<{ data: Record<string, Table> }>('/api/data/filter', { script, table: uploadedTable, timeRange });
      assignToClips(r.data);
    });

  async function loadCsv(text: string) {
    await run('Parsing table…', async () => {
      const { table } = await post<{ table: Table }>('/api/data/parse-csv', { text });
      update(() => ({ uploadedTable: table }));
    });
  }

  return (
    <div className="view">
      <section className="panel">
        <h2>Financial evidence <small>time_range · chart_data</small></h2>
        <div className="row wrap">
          <span className="seg">
            <button className={mode === 'edgar' ? 'on' : ''} onClick={() => setMode('edgar')}>Match automatically (SEC EDGAR)</button>
            <button className={mode === 'upload' ? 'on' : ''} onClick={() => setMode('upload')}>Use my table</button>
          </span>
          <label>From <input type="number" value={timeRange.start} onChange={(e) => update((p) => ({ timeRange: { ...p.timeRange, start: +e.target.value } }))} /></label>
          <label>To <input type="number" value={timeRange.end} onChange={(e) => update((p) => ({ timeRange: { ...p.timeRange, end: +e.target.value } }))} /></label>
        </div>

        {mode === 'edgar' ? (
          <div className="row">
            <span className="hint">Company: <b>{script.company || '—'}</b> ({script.ticker || 'no ticker'}). Edit these in the script if wrong. Attributes: {financialClips.map((c) => c.attribute).join(', ')}</span>
            <span className="spacer" />
            <button className="primary" disabled={!!busy} onClick={retrieve}>Retrieve data</button>
          </div>
        ) : (
          <>
            <div className="row">
              <input type="file" accept=".csv,.tsv,.txt" onChange={async (e) => { const f = e.target.files?.[0]; if (f) await loadCsv(await f.text()); }} />
              <button className="ghost" onClick={() => loadCsv(SAMPLE_CSV)}>Load sample table</button>
              <span className="spacer" />
              <button className="primary" disabled={!!busy || !uploadedTable} onClick={filter}>Filter for the story</button>
            </div>
            {uploadedTable && (<><h3>Uploaded table <small>uploaded_table</small></h3><DataTable table={uploadedTable} max={8} /></>)}
          </>
        )}
        {busy && <Busy label={busy} />}
        <ErrorBox error={error} />
        {missing.length > 0 && <div className="warn">No data found for: {missing.join(', ')}. Those clips will not get a chart.</div>}
      </section>

      {Object.keys(chartData).length > 0 && (
        <section className="panel">
          <h2>Chart data per clip <small>chart_data</small></h2>
          {financialClips.filter((c) => chartData[c.id]).map((c) => (
            <div key={c.id} className="data-block">
              <h3>{c.heading} <span className={`tag attr-${c.attribute}`}>{c.attribute}</span></h3>
              <DataTable table={chartData[c.id]} />
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
