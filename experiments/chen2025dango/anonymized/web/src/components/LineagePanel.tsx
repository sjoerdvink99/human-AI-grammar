// Process 7: r10 -> [model_2 translate] r14 -> [tool_4 execute] r15* -> [tool_5 extract] r16
//            -> [human select] r17 -> [tool_5 select] r18
import type { Intermediate, Lineage } from '../types';
import { Code, DataTable, ErrorBox, Panel, Spinner } from './common';

const W = 150, H = 46, GX = 60, GY = 18;

export function LineagePanel(props: {
  canRun: boolean; busy: boolean; error: string | null; runError: string | null; stale: boolean;
  tracedCode: string | null; lineage: Lineage | null; selectedNode: string | null; selectedTable: Intermediate | null;
  onRun: () => void; onSelect: (id: string) => void;
}) {
  const { lineage } = props;
  const columns = new Map<number, string[]>();
  lineage?.nodes.forEach((n) => columns.set(n.depth, [...(columns.get(n.depth) || []), n.id]));
  const pos = new Map<string, { x: number; y: number }>();
  columns.forEach((ids, d) => ids.forEach((id, i) => pos.set(id, { x: 10 + d * (W + GX), y: 10 + i * (H + GY) })));
  const width = Math.max(...[...pos.values()].map((p) => p.x + W + 10), 300);
  const height = Math.max(...[...pos.values()].map((p) => p.y + H + 10), 80);

  return (
    <Panel title="Run & inspect" tag="P7 · r14 → r15* → r16 → r18" actions={
      <button onClick={props.onRun} disabled={!props.canRun || props.busy}>{lineage ? 'Run again' : 'Run with intermediate tables'}</button>
    }>
      {props.busy && <Spinner label="Instrumenting code (model_2) and executing (tool_4)…" />}
      <ErrorBox error={props.error} />
      {!lineage && !props.busy && <p className="muted">Runs the current code on all source tables and records every intermediate table, so you can see how the result was derived.</p>}
      {props.stale && lineage && <p className="warn small">The code changed since this run.</p>}
      {props.runError && <div className="error small">Execution stopped: {props.runError} (tables up to that point are shown)</div>}
      {lineage && (
        <div className="lineage-layout">
          <div className="graph-wrap">
            <div className="label">Data flow <span className="tag">r16</span> — click a table <span className="tag">r17</span></div>
            <svg width={width} height={height}>
              <defs><marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#8a94a6" /></marker></defs>
              {lineage.edges.map((e, i) => {
                const a = pos.get(e.from)!, b = pos.get(e.to)!;
                const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x, y2 = b.y + H / 2;
                return <path key={i} d={`M${x1},${y1} C${x1 + GX / 2},${y1} ${x2 - GX / 2},${y2} ${x2},${y2}`} fill="none" stroke="#8a94a6" markerEnd="url(#arrow)" />;
              })}
              {lineage.nodes.map((n) => {
                const p = pos.get(n.id)!;
                const sel = n.id === props.selectedNode;
                return (
                  <g key={n.id} transform={`translate(${p.x},${p.y})`} className="node" onClick={() => props.onSelect(n.id)}>
                    <title>{n.description}</title>
                    <rect width={W} height={H} rx={6} className={`${n.source ? 'src' : n.label === 'result' ? 'res' : 'mid'}${sel ? ' sel' : ''}`} />
                    <text x={10} y={19} className="n-title">{n.label.length > 18 ? n.label.slice(0, 17) + '…' : n.label}</text>
                    <text x={10} y={36} className="n-sub">{n.source ? 'source' : n.step ? `step ${n.step}` : ''}</text>
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="selected">
            {props.selectedTable ? <>
              <div className="label">{props.selectedTable.name} <span className="tag">r18</span></div>
              <p className="muted small">{props.selectedTable.description}{props.selectedTable.inputs.length ? ` · from ${props.selectedTable.inputs.join(', ')}` : ''}</p>
              <DataTable columns={props.selectedTable.columns} rows={props.selectedTable.rows} rowCount={props.selectedTable.rowCount} max={100} />
            </> : <p className="muted">Select a table in the flow to see its contents.</p>}
          </div>
        </div>
      )}
      {props.tracedCode && <details className="fold"><summary>Instrumented code <span className="tag">r14</span></summary><Code code={props.tracedCode} /></details>}
    </Panel>
  );
}
