/**
 * P1 [tool translate] r7 → r8 and P2 [human specify] r9 → [tool translate] r8_2: grouped response view.
 * P14 [tool translate] r7 → r71: table + CSV download.
 */
import { useStore } from '../store';
import type { EvaluatedRecord, InspectSettings, ResponseRecord } from '../types';
import { groupBy, groupOptions } from '../engine/group';
import { incoming, outputRecords } from '../engine/graph';
import { recordsToTable, tableToCsv } from '../engine/table';
import { fmt } from './charts';

export function filterRecords<T extends ResponseRecord>(records: T[], filter: string): T[] {
  const f = filter.trim().toLowerCase();
  if (!f) return records;
  return records.filter((r) => r.response.toLowerCase().includes(f) || r.prompt.toLowerCase().includes(f) || Object.values(r.vars).some((v) => v.toLowerCase().includes(f)));
}

export function InspectControls({ records, value, onChange }: { records: ResponseRecord[]; value: InspectSettings; onChange: (s: InspectSettings) => void }) {
  return (
    <div className="row wrap inspect-controls">
      <select className="nodrag" value={value.layout} onChange={(e) => onChange({ ...value, layout: e.target.value as any })}>
        <option value="grouped">grouped</option>
        <option value="table">table</option>
      </select>
      <label className="nodrag small">
        by
        <select value={value.groupBy} onChange={(e) => onChange({ ...value, groupBy: e.target.value })}>
          {groupOptions(records).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <input className="nodrag filter" placeholder="filter…" value={value.filter} onChange={(e) => onChange({ ...value, filter: e.target.value })} />
    </div>
  );
}

function EvalBadge({ r }: { r: ResponseRecord }) {
  const e = (r as EvaluatedRecord).eval;
  if (!e) return null;
  if (e.error) return <span className="badge err" title={e.error}>!</span>;
  if (e.value === 'pass') return <span className="badge pass">pass</span>;
  if (e.value === 'fail') return <span className="badge fail">fail</span>;
  if (typeof e.value === 'number') return <span className="badge num" title={e.explanation}>{fmt(e.value)}</span>;
  return null;
}

export function ResponseView({ records, settings, compact }: { records: ResponseRecord[]; settings: InspectSettings; compact?: boolean }) {
  const rs = filterRecords(records, settings.filter);
  if (!records.length) return <div className="empty">No responses yet.</div>;
  if (settings.layout === 'table') {
    // rows = groups, columns = models (or a single column)
    const models = [...new Set(rs.map((r) => r.model))];
    return (
      <div className="table-wrap nowheel">
        <table className="resp-table">
          <thead>
            <tr>
              <th>{settings.groupBy ? settings.groupBy.replace('$', '') : ''}</th>
              {models.map((m) => (
                <th key={m}>{m}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groupBy(rs, settings.groupBy).map(([k, g]) => (
              <tr key={k}>
                <th className="group-key">{k}</th>
                {models.map((m) => (
                  <td key={m}>
                    {g
                      .filter((r) => r.model === m)
                      .map((r) => (
                        <div key={r.id} className={`resp ${compact ? 'clip' : ''}`}>
                          <EvalBadge r={r} />
                          {r.error ? <span className="error">{r.error}</span> : r.response}
                        </div>
                      ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="grouped">
      {groupBy(rs, settings.groupBy).map(([k, g]) => (
        <div key={k} className="group">
          {settings.groupBy && <div className="group-key">{k}</div>}
          {g.map((r) => (
            <div key={r.id} className="resp-card">
              <div className="resp-meta">
                <span className="model">{r.model}</span>
                {Object.entries(r.vars)
                  .filter(([v]) => v !== settings.groupBy)
                  .map(([v, val]) => (
                    <span key={v} className="var" title={val}>
                      {v}={val.length > 24 ? val.slice(0, 23) + '…' : val}
                    </span>
                  ))}
                <EvalBadge r={r} />
              </div>
              <div className={`resp ${compact ? 'clip' : ''}`}>{r.error ? <span className="error">{r.error}</span> : r.response}</div>
              {!compact && (r as EvaluatedRecord).eval?.explanation && <div className="explanation">{(r as EvaluatedRecord).eval.explanation}</div>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** right-hand panel: full-size inspector for the selected node */
export function InspectorPanel() {
  const id = useStore((s) => s.selectedNode);
  const node = useStore((s) => s.nodes.find((n) => n.id === s.selectedNode));
  const set = useStore((s) => s.set);
  useStore((s) => s.records);
  useStore((s) => s.evalRuns);
  useStore((s) => s.edges);
  const records = id ? panelRecords(id) : [];
  const settings = useStore((s) => s.panelSettings);
  if (!id || !node) return null;
  return (
    <aside className="inspector">
      <div className="inspector-head">
        <strong>{(node.data as any).label}</strong>
        <span className="muted">{records.length} responses</span>
        <button className="link" onClick={() => set({ tableFor: id })}>
          table / CSV
        </button>
        <button className="icon" onClick={() => set({ selectedNode: null })}>
          ×
        </button>
      </div>
      <InspectControls records={records} value={settings} onChange={(panelSettings) => set({ panelSettings })} />
      <div className="inspector-body">
        <ResponseView records={records} settings={settings} />
      </div>
    </aside>
  );
}

/** records shown for a node: its own output, or for inspect/vis nodes the output of what feeds them */
export function panelRecords(id: string): ResponseRecord[] {
  const g = useStore.getState().graph();
  const n = g.nodes.find((x) => x.id === id);
  if (!n) return [];
  if (n.type === 'inspect' || n.type === 'vis') {
    const src = incoming(g, id)[0];
    return src ? outputRecords(g, src.source) : [];
  }
  return outputRecords(g, id);
}

/** P14: r71 table modal */
export function TableModal() {
  const id = useStore((s) => s.tableFor);
  const set = useStore((s) => s.set);
  useStore((s) => s.records);
  useStore((s) => s.evalRuns);
  if (!id) return null;
  const table = recordsToTable(panelRecords(id));
  const download = () => {
    const blob = new Blob([tableToCsv(table)], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `responses-${id}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  return (
    <div className="modal-backdrop" onClick={() => set({ tableFor: null })}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <strong>Response table</strong>
          <span className="muted">
            {table.rows.length} rows × {table.columns.length} columns
          </span>
          <button onClick={download}>Download CSV</button>
          <button className="icon" onClick={() => set({ tableFor: null })}>
            ×
          </button>
        </div>
        <div className="table-wrap modal-body">
          <table className="data-table">
            <thead>
              <tr>
                {table.columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((c, j) => (
                    <td key={j}>{c}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
