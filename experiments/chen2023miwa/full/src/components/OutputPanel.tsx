// input_data, scraped_data (v1 from the demonstration, v2 from the full run), run_request (process 5)
// and alerts (process 6), shown together under the page.
import { useState } from 'react';
import { parseCsv } from '../lib/csv.ts';
import { tableToCsv } from '../lib/table.ts';
import type { Alert, DataTable, InputData } from '../lib/types.ts';
import { DataGrid } from './DataGrid.tsx';

export const SAMPLE_CSV = 'last_name\nSmith\nGarcia\nLee\nPatel\nZhou\n';

interface Props {
  input: InputData | null;
  demoData: DataTable;
  runData: DataTable | null;
  running: boolean;
  progress: string;
  alerts: Alert[];
  canRun: boolean;
  onInput(d: InputData | null): void;
  onRun(): void;
  onStop(): void;
  onShowAlert(a: Alert): void;
}

type Tab = 'data' | 'input' | 'alerts';

export function OutputPanel(p: Props) {
  const [tab, setTab] = useState<Tab>('data');
  const shown = p.runData ?? p.demoData;
  const alertTab = p.alerts.length ? `Alerts (${p.alerts.length})` : 'Alerts';

  const upload = async (f: File | undefined) => {
    if (!f) return;
    p.onInput(parseCsv(await f.text(), f.name));
    setTab('input');
  };

  const download = () => {
    const blob = new Blob([tableToCsv(shown)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'scraped_data.csv';
    a.click();
  };

  return (
    <section className="panel output">
      <header className="tabs">
        <button className={tab === 'data' ? 'active' : ''} onClick={() => setTab('data')}>Scraped data</button>
        <button className={tab === 'input' ? 'active' : ''} onClick={() => setTab('input')}>Input data{p.input ? ` · ${p.input.name}` : ''}</button>
        <button className={`${tab === 'alerts' ? 'active' : ''} ${p.alerts.length ? 'warn' : ''}`} onClick={() => setTab('alerts')}>{alertTab}</button>
        <span className="spacer" />
        {p.running ? (
          <button className="danger" onClick={p.onStop}>■ Stop</button>
        ) : (
          <button className="primary" onClick={() => { p.onRun(); setTab('data'); }} disabled={!p.canRun} title="Execute the whole script and collect results">▶ Run all</button>
        )}
      </header>

      {tab === 'data' && (
        <div className="tab-body">
          <div className="toolbar">
            <span className="sub">
              {p.running ? p.progress : p.runData ? `Result of the full run: ${p.runData.rows.length} rows` : `Collected during the demonstration: ${p.demoData.rows.length} rows — press Run all to execute the script`}
            </span>
            <span className="spacer" />
            <button onClick={download} disabled={!shown.rows.length}>Export CSV</button>
          </div>
          {shown.columns.length ? <DataGrid table={shown} /> : <p className="empty">No data yet. Scrape elements on the page to start.</p>}
        </div>
      )}

      {tab === 'input' && (
        <div className="tab-body">
          <div className="toolbar">
            <label className="file">
              Upload CSV <input type="file" accept=".csv,text/csv" onChange={(e) => upload(e.target.files?.[0])} />
            </label>
            <button onClick={() => p.onInput(parseCsv(SAMPLE_CSV, 'sample-last-names.csv'))}>Use sample names</button>
            <button onClick={() => p.onInput(null)} disabled={!p.input}>Remove</button>
            <span className="sub">Optional. In Type mode, values from this table can be entered into form fields.</span>
          </div>
          {p.input ? <DataGrid table={p.input} /> : <p className="empty">No input data uploaded.</p>}
        </div>
      )}

      {tab === 'alerts' && (
        <div className="tab-body">
          {p.alerts.length === 0 ? (
            <p className="empty">No problems detected. Alerts appear here while the script runs.</p>
          ) : (
            <ul className="alerts">
              {p.alerts.map((a) => (
                <li key={a.key} className={`alert ${a.kind}`}>
                  <span className="badge">{a.kind.replace('-', ' ')}</span>
                  <span>{a.message}</span>
                  {a.traceIds?.length ? <button onClick={() => p.onShowAlert(a)}>Show in trace</button> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
