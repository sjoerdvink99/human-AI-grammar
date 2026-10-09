// r13 / r22 / r26 / r30 — charts produced by tool_2, newest first, each with its table (r12 …).
import { useState } from 'react';
import { setState, useStore } from '../store';

const PROCESS_NAMES: Record<string, string> = {
  p2: 'added dimension',
  p4: 'discovered dimension',
  p5: 'prompt comparison',
  p6: 'subset',
};

export function ChartList() {
  const charts = useStore((s) => s.charts);
  const reportSelection = useStore((s) => s.reportSelection);
  const labels = useStore((s) => s.labels);
  const [tableFor, setTableFor] = useState<string | null>(null);
  if (!charts.length) return null;

  // A chart reflects the labels at the time it was drawn; flag it when labels were corrected since.
  const humanCount = Object.values(labels).reduce((n, m) => n + Object.values(m).filter((l) => l.source === 'human').length, 0);

  return (
    <section className="charts">
      <h2>Charts</h2>
      {humanCount > 0 && (
        <p className="muted small">
          {humanCount} label{humanCount === 1 ? '' : 's'} corrected by you. Run an analysis again to include corrections in a chart.
        </p>
      )}
      {charts.map((c) => (
        <figure key={c.id} className="chart-card">
          <div className="card-head">
            <span className="tag">{PROCESS_NAMES[c.process] ?? c.process}</span>
            <label className="check small">
              <input
                type="checkbox"
                checked={reportSelection.includes(c.id)}
                onChange={() =>
                  setState((s) => ({
                    reportSelection: s.reportSelection.includes(c.id)
                      ? s.reportSelection.filter((x) => x !== c.id)
                      : [...s.reportSelection, c.id],
                  }))
                }
              />
              in report
            </label>
            <button className="link small" onClick={() => setTableFor(tableFor === c.id ? null : c.id)}>
              {tableFor === c.id ? 'chart' : 'table'}
            </button>
            <button
              className="x"
              title="Delete chart"
              onClick={() => setState((s) => ({ charts: s.charts.filter((x) => x.id !== c.id), reportSelection: s.reportSelection.filter((x) => x !== c.id) }))}
            >
              ×
            </button>
          </div>
          {tableFor === c.id ? (
            <table className="data">
              <thead>
                <tr>
                  {c.table.columns.map((col) => (
                    <th key={col}>{col}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {c.table.rows.map((r, i) => (
                  <tr key={i}>
                    <td>{r.dimension}</td>
                    <td>{r.value}</td>
                    {c.table.groups.map((g) => (
                      <td key={g} className="num">
                        {r.counts[g]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="chart-svg" dangerouslySetInnerHTML={{ __html: c.svg }} />
          )}
        </figure>
      ))}
    </section>
  );
}
