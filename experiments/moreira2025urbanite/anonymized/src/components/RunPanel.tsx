// Process 10: tool_2 execute r16 + r22 → r23; human select r24; tool_1 translate → r25.
import { useEffect, useState } from 'react';
import type { ChartType, TableResult } from '../../shared/types.ts';
import { api, useAction } from '../lib/api.ts';
import { usePlan } from '../state.ts';
import { Chart } from './Chart.tsx';

const TYPES: ChartType[] = ['table', 'bar', 'line', 'scatter'];

export function RunPanel({ stepId, code }: { stepId: string; code: string }) {
  const { state } = usePlan();
  const { busy, error, run } = useAction();
  const [r23, setR23] = useState<TableResult | null>(null);
  const [r24, setR24] = useState<{ type: ChartType; x: string; y: string }>({ type: 'table', x: '', y: '' });
  useEffect(() => setR23(null), [stepId, code]);

  const execute = () =>
    run('Running', async () => {
      const t = await api<TableResult>('execute', { sql: code, dataset: state.dataset });
      setR23(t);
      const numericCols = t.columns.filter((_, i) => t.rows.some((r) => typeof r[i] === 'number'));
      const x = t.columns.find((c) => !numericCols.includes(c)) ?? t.columns[0] ?? '';
      const y = numericCols.find((c) => c !== x) ?? t.columns[1] ?? '';
      setR24((s) => ({ ...s, x, y }));
    });

  return (
    <>
      <h3>Run <span className="id">r22 → r23 → r25</span></h3>
      <div className="row">
        <button className="primary" disabled={!state.dataset || !!busy} onClick={execute}>Run on {state.dataset?.name ?? 'dataset'}</button>
        {!state.dataset && <span className="muted small">Load a dataset first.</span>}
      </div>
      {busy && <div className="loading">{busy}…</div>}
      {error && <div className="error">{error}</div>}
      {r23 && (
        <>
          <div className="row chart-controls">
            <div className="segmented" role="radiogroup" aria-label="Chart type (r24)">
              {TYPES.map((t) => (
                <button key={t} className={r24.type === t ? 'on' : ''} onClick={() => setR24({ ...r24, type: t })}>{t}</button>
              ))}
            </div>
            {r24.type !== 'table' && (
              <>
                <label>x <select value={r24.x} onChange={(e) => setR24({ ...r24, x: e.target.value })}>{r23.columns.map((c) => <option key={c}>{c}</option>)}</select></label>
                <label>y <select value={r24.y} onChange={(e) => setR24({ ...r24, y: e.target.value })}>{r23.columns.map((c) => <option key={c}>{c}</option>)}</select></label>
              </>
            )}
          </div>
          <Chart t={r23} type={r24.type} x={r24.x} y={r24.y} />
        </>
      )}
    </>
  );
}
