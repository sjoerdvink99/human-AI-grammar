import { useState } from 'react';
import { useStore } from '../store';
import { exportCheckpoint } from '../tools/train';
import { BarChart, LineChart } from '../charts';
import { num, Table } from '../ui';
import { Empty } from './Process2';

/** Process 6: r18 + r13 → [human select] r38 (epoch) → [tool_1 execute] r39 (checkpoint weights) */
export function Process6() {
  const { round } = useStore();
  const [epoch, setEpoch] = useState<number | null>(null); // r38
  const [r39, setR39] = useState<{ epoch: number; weights: number[] } | null>(null);
  const [err, setErr] = useState('');
  if (!round.checkpoints || !round.adapter) return <Empty />;
  const adapter = round.adapter;
  const best = round.checkpoints.reduce((b, c) => ((c.valLoss ?? Infinity) < (b.valLoss ?? Infinity) ? c : b), round.checkpoints[0]);

  function execute() {
    if (epoch == null) return;
    try {
      setR39({ epoch, weights: exportCheckpoint(adapter, epoch) });
      setErr('');
    } catch (e) {
      setErr(String(e));
    }
  }

  function download() {
    if (!r39) return;
    const blob = new Blob(
      [JSON.stringify({ epoch: r39.epoch, temperature: adapter.temperature, records: adapter.records.slice(0, r39.weights.length).map((r, i) => ({ ...r, logWeight: r39.weights[i] })) }, null, 2)],
      { type: 'application/json' },
    );
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `adapter-round${round.index}-epoch${r39.epoch}.json`;
    a.click();
  }

  return (
    <div className="process">
      <p className="lead">
        Pick a checkpoint from the per-epoch evaluation (<code>r18</code>) and export its weights (<code>r39</code>). Lowest val loss: epoch {best.epoch}.
      </p>
      <div className="row">
        <div className="panel">
          <h3>
            Checkpoints <code>r18</code>
          </h3>
          <LineChart
            xs={round.checkpoints.map((c) => c.epoch)}
            series={[
              { name: 'train loss', values: round.checkpoints.map((c) => c.trainLoss), color: '#3b6fb6' },
              { name: 'val loss', values: round.checkpoints.map((c) => c.valLoss), color: '#e07a2e' },
            ]}
            selectedX={epoch ?? undefined}
            onSelectX={setEpoch}
          />
          <Table
            rows={adapter.checkpoints.map((c) => ({ epoch: c.epoch, trainLoss: c.trainLoss, valLoss: c.valLoss }))}
            max={8}
            onRowClick={(c) => setEpoch(c.epoch)}
            rowClass={(c) => (c.epoch === epoch ? 'selected' : '')}
            cols={[
              { key: 'e', label: 'Epoch', render: (c) => c.epoch + (c.epoch === best.epoch ? ' ★' : '') },
              { key: 't', label: 'Train loss', render: (c) => num(c.trainLoss, 4) },
              { key: 'v', label: 'Val loss', render: (c) => num(c.valLoss, 4) },
            ]}
          />
        </div>
        <div className="panel" style={{ flex: 1 }}>
          <h3>
            Selected checkpoint <code>r38</code>: {epoch ?? '—'}
          </h3>
          <div className="run-bar">
            <button className="primary" disabled={epoch == null} onClick={execute}>
              Export checkpoint → r39
            </button>
            {r39 && <button onClick={download}>Download JSON</button>}
          </div>
          {err && <div className="error">{err}</div>}
          {r39 && (
            <>
              <h4>
                Weights <code>r39</code> at epoch {r39.epoch}
              </h4>
              <BarChart
                width={520}
                data={r39.weights
                  .map((w, i) => ({ label: adapter.records[i]?.prompt.slice(0, 22) + '…', value: w, color: w >= 0 ? '#2a9d5c' : '#d1495b' }))
                  .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
                  .slice(0, 15)
                  .map((d) => ({ ...d, value: Math.abs(d.value) }))}
              />
              <p className="muted small">Top 15 records by log-weight (|value|; green positive, red negative).</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
