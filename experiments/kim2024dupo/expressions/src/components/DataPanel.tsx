// P1 · [human specify]: data + chart_settings.
import type { ChartSettings, Data } from '../types';
import { SAMPLES, defaultSettings, parseCsv } from '../data/samples';

interface Props {
  data: Data;
  settings: ChartSettings;
  onData: (d: Data, s: ChartSettings) => void;
  onSettings: (s: ChartSettings) => void;
  onCreate: () => void;
}

export function DataPanel({ data, settings, onData, onSettings, onCreate }: Props) {
  const set = <K extends keyof ChartSettings>(k: K, v: ChartSettings[K]) => onSettings({ ...settings, [k]: v });
  const fieldOpts = data.fields.map((f) => <option key={f.name} value={f.name}>{f.name} ({f.type[0].toUpperCase()})</option>);
  return (
    <section className="panel">
      <h2><span className="step">1</span> Data &amp; chart</h2>
      <label>Dataset
        <select value={SAMPLES.findIndex((s) => s.data.name === data.name)} onChange={(e) => { const s = SAMPLES[Number(e.target.value)]; if (s) onData(s.data, s.settings); }}>
          {SAMPLES.map((s, i) => <option key={i} value={i}>{s.data.name}</option>)}
          {!SAMPLES.some((s) => s.data.name === data.name) && <option value={-1}>{data.name}</option>}
        </select>
      </label>
      <label className="file">Or upload CSV
        <input type="file" accept=".csv,text/csv" onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const d = parseCsv(f.name.replace(/\.csv$/i, ''), await f.text());
          onData(d, defaultSettings(d));
        }} />
      </label>
      <details>
        <summary>Table ({data.rows.length} rows × {data.fields.length} columns)</summary>
        <div className="table-wrap">
          <table>
            <thead><tr>{data.fields.map((f) => <th key={f.name}>{f.name}</th>)}</tr></thead>
            <tbody>{data.rows.slice(0, 50).map((r, i) => <tr key={i}>{data.fields.map((f) => <td key={f.name}>{String(r[f.name] ?? '')}</td>)}</tr>)}</tbody>
          </table>
        </div>
      </details>
      <div className="grid2">
        <label>Mark
          <select value={settings.mark} onChange={(e) => set('mark', e.target.value as ChartSettings['mark'])}>
            {['bar', 'line', 'point', 'area'].map((m) => <option key={m}>{m}</option>)}
          </select>
        </label>
        <label>Aggregate
          <select value={settings.aggregate} onChange={(e) => set('aggregate', e.target.value as ChartSettings['aggregate'])}>
            {['none', 'sum', 'mean', 'count'].map((m) => <option key={m}>{m}</option>)}
          </select>
        </label>
        <label>X<select value={settings.x} onChange={(e) => set('x', e.target.value)}>{fieldOpts}</select></label>
        <label>Y<select value={settings.y} onChange={(e) => set('y', e.target.value)}>{fieldOpts}</select></label>
        <label>Color
          <select value={settings.color ?? ''} onChange={(e) => set('color', e.target.value || null)}>
            <option value="">(none)</option>{fieldOpts}
          </select>
        </label>
        <label>Size (desktop)
          <span className="row">
            <input type="number" value={settings.width} onChange={(e) => set('width', Number(e.target.value))} />
            ×<input type="number" value={settings.height} onChange={(e) => set('height', Number(e.target.value))} />
          </span>
        </label>
      </div>
      <label>Title<input value={settings.title} onChange={(e) => set('title', e.target.value)} /></label>
      <button className="primary" onClick={onCreate}>Create source design</button>
    </section>
  );
}
