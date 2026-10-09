import { useEffect, useRef, useState } from 'react';
import { useApp, currentScript, currentChartData } from '../store.ts';
import { post, get } from '../api.ts';
import { useTask, Status, Step } from '../components/common.tsx';
import { ChartPlayer } from '../components/ChartPlayer.tsx';
import { checkSpec } from '../tools/vega.ts';
import { parseCsv } from '../tools/csv.ts';
import type { Table, ChartSettings, Cell } from '../../../shared/types.ts';

interface Catalog { id: string; name: string; unit: string; start: string; end: string }

/** Processes 5, 6 (chart data), 7 (spec generation, check, render) and 8 (human modify data + settings). */
export function ChartPanel() {
  const s = useApp();
  const script = currentScript(s);
  const data = currentChartData(s);
  const { busy, error, run } = useTask();
  const [mode, setMode] = useState<'bundled' | 'upload'>(s.uploaded_table ? 'upload' : 'bundled');
  const [catalog, setCatalog] = useState<Catalog[]>([]);
  const [datasetId, setDatasetId] = useState('');
  const [matched, setMatched] = useState<{ id: string; score: number }[]>([]);
  const capture = useRef(false);

  useEffect(() => { get<Catalog[]>('datasets').then(setCatalog).catch(() => undefined); }, []);
  if (!script) return <div className="panel empty">Generate a script first (tab 1).</div>;

  /** Process 5: [human specify] time_range → [tool_2 match] chart_data */
  const matchData = () => run('tool_2 match', async () => {
    const r = await post<Table & { matched: { id: string; score: number }[] }>('match-dataset', { script, time_range: s.time_range, dataset_id: datasetId || undefined });
    setMatched(r.matched);
    const { matched: _m, ...table } = r;
    s.set({ chart_data_versions: [table], vega_spec: null, spec_check: null, chart_svg: null });
  });
  /** Process 6: [human specify] time_range → [model_1 select] chart_data */
  const selectData = () => run('model_1 select', async () => {
    const r = await post<{ chart_data: Table }>('select-data', { script, uploaded_table: s.uploaded_table, time_range: s.time_range });
    s.set({ chart_data_versions: [r.chart_data], vega_spec: null, spec_check: null, chart_svg: null });
  });
  /** Process 7: [model_1 generate] vega_spec → [tool_3 evaluate] spec_check → [tool_3 execute] chart */
  const generateSpec = () => run('model_1 generate (Vega-Lite spec)', async () => {
    const base = s.chart_data_versions[0];
    const { vega_spec } = await post<{ vega_spec: Record<string, unknown> }>('vega-spec', { chart_data: base, visual_metaphor: s.visual_metaphor });
    const spec_check = checkSpec(vega_spec, base);
    capture.current = spec_check.verdict === 'valid';
    s.set({ vega_spec, spec_check, chart_svg: null, chart_data_versions: [base], chart_settings: { ...s.chart_settings, title: '', color: '', markType: '' } });
    if (spec_check.verdict === 'invalid') throw new Error('spec_check: invalid — see messages and regenerate');
  });

  const onFile = async (f: File) => {
    try { s.set({ uploaded_table: { ...parseCsv(await f.text()), source: f.name } }); } catch (e) { alert((e as Error).message); }
  };

  const canRender = s.vega_spec && data && s.spec_check?.verdict === 'valid';

  return (
    <div className="panel two-col wide-right">
      <section className="col">
        <h2>Chart data</h2>
        <div className="seg">
          <button className={mode === 'bundled' ? 'on' : ''} onClick={() => setMode('bundled')}>Bundled data</button>
          <button className={mode === 'upload' ? 'on' : ''} onClick={() => setMode('upload')}>Upload table</button>
        </div>
        <div className="row">
          <label>From <input type="month" value={s.time_range.start} onChange={(e) => s.set({ time_range: { ...s.time_range, start: e.target.value } })} /></label>
          <label>To <input type="month" value={s.time_range.end} onChange={(e) => s.set({ time_range: { ...s.time_range, end: e.target.value } })} /></label>
        </div>
        {mode === 'bundled' ? (
          <>
            <label>Dataset
              <select value={datasetId} onChange={(e) => setDatasetId(e.target.value)}>
                <option value="">auto — match to script</option>
                {catalog.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.start}–{c.end})</option>)}
              </select>
            </label>
            <div className="row"><button className="primary" disabled={!!busy} onClick={matchData}>Match data</button><Step op="human specify → tool_2 match" /></div>
            {matched.length > 0 && <p className="hint">Match scores: {matched.slice(0, 4).map((m) => `${m.id} ${m.score}`).join(' · ')}</p>}
            <p className="hint">Bundled series are approximate demo data.</p>
          </>
        ) : (
          <>
            <input type="file" accept=".csv,.tsv,.txt" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
            {s.uploaded_table && <p className="hint">{s.uploaded_table.source}: {s.uploaded_table.rows.length} rows · {s.uploaded_table.columns.join(', ')}</p>}
            <div className="row"><button className="primary" disabled={!!busy || !s.uploaded_table} onClick={selectData}>Select data</button><Step op="human specify → model_1 select" /></div>
          </>
        )}
        {data && <p className="hint">chart_data_{s.chart_data_versions.length}: {data.rows.length} rows — {data.source}</p>}
        <div className="row">
          <button className="primary" disabled={!!busy || !data} onClick={generateSpec}>{s.vega_spec ? 'Regenerate chart' : 'Generate chart'}</button>
          <Step op="model_1 generate → tool_3 evaluate → tool_3 execute" />
        </div>
        {!s.visual_metaphor && data && <p className="hint">Tip: generate illustrations first so the chart can echo the visual metaphor.</p>}
        <Status busy={busy} error={error} />
        {s.spec_check && (
          <div className={`check ${s.spec_check.verdict}`}>
            spec_check: <b>{s.spec_check.verdict}</b>
            {s.spec_check.messages.map((m, i) => <div key={i} className="msg">{m}</div>)}
          </div>
        )}
        {s.vega_spec && <details><summary>Vega-Lite spec</summary><JsonCode value={s.vega_spec} /></details>}
      </section>
      <section className="col">
        <h2>Chart <small>{s.chart_data_versions.length > 1 ? 'chart_2 (modified)' : 'chart_1'}</small></h2>
        {canRender ? (
          <ChartPlayer spec={s.vega_spec!} data={data!} settings={s.chart_settings} controls={false}
            onReady={(view) => {
              if (capture.current) { capture.current = false; view.toSVG().then((svg) => useApp.getState().set({ chart_svg: svg })); }
            }} />
        ) : <div className="empty">The chart appears here.</div>}
        {canRender && <ChartEditor />}
      </section>
    </div>
  );
}

/** Process 8: [human modify] chart_data_1 + chart_settings → [tool_3 execute] chart_2 */
function ChartEditor() {
  const s = useApp();
  const data = currentChartData(s)!;
  const [rows, setRows] = useState(data.rows);
  const [settings, setSettings] = useState<ChartSettings>(s.chart_settings);
  useEffect(() => setRows(data.rows), [data]);
  const [showAll, setShowAll] = useState(false);
  const dirty = rows !== data.rows || JSON.stringify(settings) !== JSON.stringify(s.chart_settings);

  const setCell = (i: number, c: string, v: string) => {
    const orig = data.rows[i]?.[c];
    const val: Cell = typeof orig === 'number' && v.trim() !== '' && !Number.isNaN(Number(v)) ? Number(v) : v;
    setRows(rows.map((r, j) => (j === i ? { ...r, [c]: val } : r)));
  };
  const visible = showAll ? rows : rows.slice(0, 24);

  return (
    <div className="chart-editor">
      <h3>Modify chart <Step op="human modify → tool_3 execute" /></h3>
      <div className="row wrap">
        <label>Title <input value={settings.title} placeholder="(from spec)" onChange={(e) => setSettings({ ...settings, title: e.target.value })} /></label>
        <label>Mark <select value={settings.markType} onChange={(e) => setSettings({ ...settings, markType: e.target.value as ChartSettings['markType'] })}>
          <option value="">(from spec)</option>{['line', 'bar', 'area', 'point'].map((m) => <option key={m}>{m}</option>)}</select></label>
        <label>Colour <input type="color" value={settings.color || '#2563eb'} onChange={(e) => setSettings({ ...settings, color: e.target.value })} />
          {settings.color && <button className="icon" onClick={() => setSettings({ ...settings, color: '' })}>✕</button>}</label>
        <label>W <input type="number" value={settings.width} onChange={(e) => setSettings({ ...settings, width: Number(e.target.value) })} style={{ width: 70 }} /></label>
        <label>H <input type="number" value={settings.height} onChange={(e) => setSettings({ ...settings, height: Number(e.target.value) })} style={{ width: 70 }} /></label>
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr>{data.columns.map((c) => <th key={c}>{c}</th>)}<th /></tr></thead>
          <tbody>
            {visible.map((r, i) => (
              <tr key={i}>
                {data.columns.map((c) => <td key={c}><input value={r[c] === null ? '' : String(r[c])} onChange={(e) => setCell(i, c, e.target.value)} /></td>)}
                <td><button className="icon" onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 24 && <button className="link" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer rows' : `Show all ${rows.length} rows`}</button>}
      <div className="row">
        <button className="primary" disabled={!dirty} onClick={() => {
          const patch: Partial<typeof s> = { chart_settings: settings };
          if (rows !== data.rows) patch.chart_data_versions = [...s.chart_data_versions, { ...data, rows }];
          s.set(patch);
        }}>Apply (render chart_2)</button>
        {s.chart_data_versions.length > 1 && <button onClick={() => s.set({ chart_data_versions: s.chart_data_versions.slice(0, -1) })}>Undo data edit</button>}
      </div>
    </div>
  );
}

export function JsonCode({ value }: { value: unknown }) {
  const json = JSON.stringify(value, null, 2);
  const html = json.replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+\.?\d*)/g, (m, str, colon, kw, num) =>
      str ? `<span class="${colon ? 'j-key' : 'j-str'}">${str}</span>${colon ?? ''}` : kw ? `<span class="j-kw">${kw}</span>` : num ? `<span class="j-num">${num}</span>` : m);
  return <pre className="code" dangerouslySetInnerHTML={{ __html: html }} />;
}
