import { Fragment, useState } from 'react';
import type { InspectionSettings, ResponseRecord } from '../types';
import { dimensionsOf, groupValue } from '../engine/plot';
import { download, toCSV } from '../engine/export';

export const defaultInspection = (): InspectionSettings => ({ mode: 'grouped', groupBy: 'model', filter: '', showEvals: true });

function Highlight({ text, term }: { text: string; term: string }) {
  if (!term) return <>{text}</>;
  const parts = text.split(new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
  return (
    <>
      {parts.map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

function EvalBadges({ r }: { r: ResponseRecord }) {
  return (
    <>
      {Object.entries(r.evals).map(([k, e]) => (
        <span key={k} className={`badge ${e.value === true ? 'pass' : e.value === false ? 'fail' : 'num'}`} title={`${e.label}${e.note ? `: ${e.note}` : ''}`}>
          {e.label.split(' (')[0]}: {e.value === null ? '—' : String(e.value)}
        </span>
      ))}
    </>
  );
}

/** response_view_1 / response_view_2: responses rendered under inspection_settings */
export function ResponseView({
  responses,
  settings,
  onSettings,
  compact,
}: {
  responses: ResponseRecord[];
  settings: InspectionSettings;
  onSettings: (s: InspectionSettings) => void;
  compact?: boolean;
}) {
  const dims = dimensionsOf(responses);
  const term = settings.filter.trim();
  const shown = term ? responses.filter((r) => r.text.toLowerCase().includes(term.toLowerCase())) : responses;
  const groups = new Map<string, ResponseRecord[]>();
  for (const r of shown) {
    const g = groupValue(r, settings.groupBy);
    groups.set(g, [...(groups.get(g) ?? []), r]);
  }
  const varNames = dims.filter((d) => d !== 'model');
  const set = (p: Partial<InspectionSettings>) => onSettings({ ...settings, ...p });

  return (
    <div className={`inspector ${compact ? 'compact' : ''}`}>
      <div className="inspector-controls">
        <div className="chips">
          {(['grouped', 'table'] as const).map((m) => (
            <button key={m} className={`chip ${settings.mode === m ? 'on' : ''}`} onClick={() => set({ mode: m })}>
              {m === 'grouped' ? 'Grouped list' : 'Table'}
            </button>
          ))}
        </div>
        {settings.mode === 'grouped' && (
          <label>
            <span className="muted">Group by </span>
            <select value={settings.groupBy} onChange={(e) => set({ groupBy: e.target.value })}>
              <option value="">(none)</option>
              {dims.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </label>
        )}
        <input placeholder="Find in responses…" value={settings.filter} onChange={(e) => set({ filter: e.target.value })} />
        <label>
          <input type="checkbox" checked={settings.showEvals} onChange={(e) => set({ showEvals: e.target.checked })} /> scores
        </label>
        <button className="small-btn" onClick={() => download(`responses-${new Date().toISOString().slice(0, 19)}.csv`, toCSV(responses))}>
          Export CSV
        </button>
        <span className="muted small">
          {shown.length}/{responses.length} responses
        </span>
      </div>
      {settings.mode === 'grouped' ? (
        <div className="inspector-groups">
          {[...groups.entries()].map(([g, rs]) => (
            <details key={g} open>
              <summary>
                <strong>{settings.groupBy ? `${settings.groupBy} = ${g}` : 'All responses'}</strong> <span className="muted">({rs.length})</span>
              </summary>
              {rs.map((r) => (
                <div key={r.id} className="response-card">
                  <div className="card-meta">
                    <span className="badge">{r.model}</span>
                    {r.sampleIndex > 0 && <span className="badge">#{r.sampleIndex + 1}</span>}
                    {Object.entries(r.vars).map(([k, v]) => (
                      <span key={k} className="var-chip" title={v}>
                        {k}: {v.slice(0, 40)}
                      </span>
                    ))}
                    {settings.showEvals && <EvalBadges r={r} />}
                  </div>
                  {r.error ? <div className="error-text">{r.error}</div> : <div className="response-text"><Highlight text={r.text} term={term} /></div>}
                  {!compact && (
                    <details className="muted small">
                      <summary>prompt</summary>
                      <pre className="prompt-text">{r.prompt}</pre>
                    </details>
                  )}
                </div>
              ))}
            </details>
          ))}
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data-table responses-table">
            <thead>
              <tr>
                {varNames.map((v) => (
                  <th key={v}>{v}</th>
                ))}
                <th>model</th>
                <th>response</th>
                {settings.showEvals && <th>scores</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id}>
                  {varNames.map((v) => (
                    <td key={v}>{r.vars[v] ?? r.metavars[v] ?? ''}</td>
                  ))}
                  <td>{r.model}</td>
                  <td className="response-text">{r.error ? <span className="error-text">{r.error}</span> : <Highlight text={r.text} term={term} />}</td>
                  {settings.showEvals && (
                    <td>
                      <EvalBadges r={r} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function InspectorModal({ title, responses, onClose }: { title: string; responses: ResponseRecord[]; onClose: () => void }) {
  const [settings, setSettings] = useState(defaultInspection);
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose}>
            ✕
          </button>
        </div>
        <ResponseView responses={responses} settings={settings} onSettings={setSettings} />
      </div>
    </div>
  );
}
