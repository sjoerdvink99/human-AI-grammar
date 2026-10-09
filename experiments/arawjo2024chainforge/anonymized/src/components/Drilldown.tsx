/**
 * P13: (r23 + r24) → [tool translate] → r69 enlarged view → [human select] → r70 selection record.
 */
import { useState } from 'react';
import { useStore } from '../store';
import type { EvaluatedRecord } from '../types';
import { defaultGroup, groupKey, groupOptions } from '../engine/group';
import { EvalChart, fmt, runSummary } from './charts';

export function Drilldown() {
  const id = useStore((s) => s.drilldown);
  const runs = useStore((s) => (s.drilldown ? s.evalRuns[s.drilldown] : undefined));
  const label = useStore((s) => (s.nodes.find((n) => n.id === s.drilldown)?.data as any)?.label);
  const selection = useStore((s) => s.selection);
  const set = useStore((s) => s.set);
  const [gb, setGb] = useState<string | null>(null);
  const [group, setGroup] = useState<string | null>(null);
  if (!id || !runs?.length) return null;
  const records = runs[runs.length - 1].records;
  const by = gb ?? defaultGroup(records);
  const shown = group === null ? records : records.filter((r) => groupKey(r, by) === group);
  const select = (r: EvaluatedRecord) => set({ selection: { evaluator: id, group: groupKey(r, by), record: r } });
  const close = () => {
    set({ drilldown: null });
    setGroup(null);
  };
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <strong>{label}</strong>
          <span className="muted">{runSummary(records)}</span>
          <label className="small">
            group by
            <select value={by} onChange={(e) => (setGb(e.target.value), setGroup(null))}>
              {groupOptions(records).map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <button className="icon" onClick={close}>
            ×
          </button>
        </div>
        <div className="drill">
          <div className="drill-chart">
            <EvalChart
              records={records}
              groupBy={by}
              chart="strip"
              width={420}
              onGroupClick={(g) => setGroup(g === group ? null : g)}
              onPointClick={select}
              highlight={selection?.record.id}
            />
            <div className="hint">Click a group to filter the list, click a point or a row to select a response.</div>
          </div>
          <div className="drill-list">
            <div className="sub">
              {group === null ? 'All responses' : `Group: ${group}`} ({shown.length})
              {group !== null && (
                <button className="link" onClick={() => setGroup(null)}>
                  show all
                </button>
              )}
            </div>
            <table className="data-table selectable">
              <thead>
                <tr>
                  <th>value</th>
                  <th>model</th>
                  <th>response</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id} className={selection?.record.id === r.id ? 'selected' : ''} onClick={() => select(r)}>
                    <td>{r.eval.error ? '!' : typeof r.eval.value === 'number' ? fmt(r.eval.value) : String(r.eval.value)}</td>
                    <td>{r.model}</td>
                    <td>
                      <div className="clip-cell">{r.response}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

/** r70 shown as a pinned card */
export function SelectionCard() {
  const sel = useStore((s) => s.selection);
  const set = useStore((s) => s.set);
  if (!sel) return null;
  const r = sel.record;
  return (
    <div className="selection-card">
      <div className="modal-head">
        <strong>Selected response</strong>
        <span className="badge">{typeof r.eval.value === 'number' ? fmt(r.eval.value) : String(r.eval.value)}</span>
        <button className="link" onClick={() => navigator.clipboard?.writeText(JSON.stringify(sel, null, 2))}>
          copy JSON
        </button>
        <button className="icon" onClick={() => set({ selection: null })}>
          ×
        </button>
      </div>
      <dl>
        <dt>group</dt>
        <dd>{sel.group}</dd>
        <dt>model</dt>
        <dd>{r.model}</dd>
        {Object.entries(r.vars).map(([k, v]) => (
          <div key={k} className="dl-row">
            <dt>{`{${k}}`}</dt>
            <dd>{v}</dd>
          </div>
        ))}
        <dt>prompt</dt>
        <dd className="pre">{r.prompt}</dd>
        <dt>response</dt>
        <dd className="pre">{r.response}</dd>
        {r.eval.explanation && (
          <>
            <dt>explanation</dt>
            <dd>{r.eval.explanation}</dd>
          </>
        )}
      </dl>
    </div>
  );
}
