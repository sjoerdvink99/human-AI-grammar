// response_view / evaluated_response_view, configured by inspection_settings (process 2, 13)
import { useMemo } from 'react';
import type { EvalValue, InspectionSettings, ResponseRecord } from '../types';
import { groupKeys, keyValue } from '../lib/flow';
import { evalKeys } from './Plot';
import { useApp } from '../context';
import { exportResponses } from '../lib/export';

export const defaultInspection: InspectionSettings = { layout: 'grouped', groupBy: ['LLM'], tableRow: '', tableCol: 'LLM', evalKey: '' };

function Badge({ name, v }: { name: string; v: EvalValue }) {
  const cls = v === null ? 'badge bad' : v === true ? 'badge ok' : v === false ? 'badge no' : 'badge num';
  return <span className={cls} title={name}>{name}: {v === null ? 'invalid' : String(v)}</span>;
}

function summarize(rs: ResponseRecord[], key: string): string {
  const vals = rs.flatMap((r) => r.evals[key] ?? []).filter((v) => v !== null) as (number | boolean)[];
  if (!vals.length) return '';
  if (vals.every((v) => typeof v === 'boolean')) return `${((vals.filter(Boolean).length / vals.length) * 100).toFixed(0)}% true`;
  const nums = vals.map(Number);
  return `mean ${(nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2)}`;
}

function ResponseCard({ r, showPrompt = true }: { r: ResponseRecord; showPrompt?: boolean }) {
  const evs = Object.keys(r.evals);
  return (
    <div className="resp-card">
      <div className="resp-meta">
        <span className="llm-tag">{r.llm}</span>
        {Object.entries(r.vars).map(([k, v]) => <span key={k} className="var-tag" title={v}>{k} = {v.length > 40 ? v.slice(0, 39) + '…' : v}</span>)}
      </div>
      {showPrompt && <details className="prompt-details"><summary>prompt</summary>
        {r.history.length > 0 && <div className="history">{r.history.map((m, i) => <div key={i}><b>{m.role}:</b> {m.content}</div>)}</div>}
        <pre>{r.prompt}</pre></details>}
      {r.texts.map((t, i) => (
        <div key={i} className="resp-text">
          <pre>{t}</pre>
          {evs.length > 0 && <div className="badges">{evs.map((k) => <Badge key={k} name={k} v={r.evals[k][i]} />)}</div>}
        </div>
      ))}
      {r.errors.map((e, i) => <div key={i} className="error small">{e}</div>)}
    </div>
  );
}

function Grouped({ rs, keys, path, evalKey, source }: { rs: ResponseRecord[]; keys: string[]; path: Record<string, string>; evalKey: string; source: string }) {
  const { selectConfiguration } = useApp();
  if (!keys.length) return <>{rs.map((r) => <ResponseCard key={r.id} r={r} />)}</>;
  const [k, ...rest] = keys;
  const groups = new Map<string, ResponseRecord[]>();
  for (const r of rs) {
    const v = keyValue(r, k);
    groups.set(v, [...(groups.get(v) ?? []), r]);
  }
  return (
    <>
      {[...groups.entries()].map(([v, items]) => {
        const p = { ...path, [k]: v };
        const summary = evalKey ? summarize(items, evalKey) : '';
        return (
          <details key={v} className="group" open>
            <summary>
              <span className="group-key">{k}</span> {v.length > 80 ? v.slice(0, 79) + '…' : v}
              <span className="muted small"> ({items.length})</span>
              {summary && <span className="summary">{evalKey}: {summary}</span>}
              <button className="link-btn" title="Select this model / prompt configuration"
                onClick={(e) => { e.preventDefault(); selectConfiguration({ source, config: p, summary: evalKey ? { [evalKey]: summarize(items, evalKey) } : {}, at: new Date().toLocaleString() }); }}>
                ★ select
              </button>
            </summary>
            <div className="group-body"><Grouped rs={items} keys={rest} path={p} evalKey={evalKey} source={source} /></div>
          </details>
        );
      })}
    </>
  );
}

function Table({ rs, row, col }: { rs: ResponseRecord[]; row: string; col: string }) {
  const rowVals = [...new Set(rs.map((r) => keyValue(r, row)))];
  const colVals = [...new Set(rs.map((r) => keyValue(r, col)))];
  return (
    <div className="table-wrap">
      <table className="resp-table">
        <thead><tr><th>{row} \ {col}</th>{colVals.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {rowVals.map((rv) => (
            <tr key={rv}>
              <th title={rv}>{rv.length > 60 ? rv.slice(0, 59) + '…' : rv}</th>
              {colVals.map((cv) => (
                <td key={cv}>
                  {rs.filter((r) => keyValue(r, row) === rv && keyValue(r, col) === cv).map((r) => <ResponseCard key={r.id} r={r} showPrompt={false} />)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ResponseInspector({ responses, settings, onSettings, source, compact }: {
  responses: ResponseRecord[]; settings: InspectionSettings; onSettings: (s: InspectionSettings) => void; source: string; compact?: boolean;
}) {
  const keys = useMemo(() => groupKeys(responses), [responses]);
  const eks = useMemo(() => evalKeys(responses), [responses]);
  const s = { ...defaultInspection, ...settings };
  const evalKey = s.evalKey && eks.includes(s.evalKey) ? s.evalKey : eks[0] ?? '';
  const tableRow = s.tableRow && keys.includes(s.tableRow) ? s.tableRow : keys.find((k) => k !== 'LLM') ?? 'LLM';
  if (!responses.length) return <div className="muted small">No responses yet.</div>;
  return (
    <div className={`inspector ${compact ? 'compact' : ''}`}>
      <div className="inspector-bar nodrag">
        <div className="seg">
          {(['grouped', 'table'] as const).map((l) => (
            <button key={l} className={s.layout === l ? 'on' : ''} onClick={() => onSettings({ ...s, layout: l })}>{l === 'grouped' ? 'Grouped list' : 'Table'}</button>
          ))}
        </div>
        {s.layout === 'grouped' ? (
          <label>group by
            {[0, 1].map((i) => (
              <select key={i} value={s.groupBy[i] ?? ''} onChange={(e) => {
                const g = [...s.groupBy]; g[i] = e.target.value; onSettings({ ...s, groupBy: g.filter(Boolean) });
              }}>
                <option value="">{i === 0 ? '(none)' : '(then none)'}</option>
                {keys.map((k) => <option key={k} value={k}>{k}</option>)}
              </select>
            ))}
          </label>
        ) : (
          <label>rows
            <select value={tableRow} onChange={(e) => onSettings({ ...s, tableRow: e.target.value })}>{keys.map((k) => <option key={k}>{k}</option>)}</select>
            cols
            <select value={s.tableCol} onChange={(e) => onSettings({ ...s, tableCol: e.target.value })}>{keys.map((k) => <option key={k}>{k}</option>)}</select>
          </label>
        )}
        {eks.length > 0 && (
          <label>summarize
            <select value={evalKey} onChange={(e) => onSettings({ ...s, evalKey: e.target.value })}>{eks.map((k) => <option key={k}>{k}</option>)}</select>
          </label>
        )}
        <button onClick={() => exportResponses(responses, source)}>Export .xlsx</button>
      </div>
      <div className="inspector-body nowheel">
        {s.layout === 'grouped'
          ? <Grouped rs={responses} keys={s.groupBy.filter((k) => keys.includes(k))} path={{}} evalKey={evalKey} source={source} />
          : <Table rs={responses} row={tableRow} col={keys.includes(s.tableCol) ? s.tableCol : 'LLM'} />}
      </div>
    </div>
  );
}
