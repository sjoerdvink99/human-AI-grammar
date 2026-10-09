// Process 6 — compare metrics_history, [human select] a checkpoint, [tool_1 execute] export it.
import { useState } from 'react';
import type { AppState } from '../../../shared/types';
import { api } from '../api';
import { pct } from '../colors';

export function CheckpointPanel({ s, update, onError }: { s: AppState; update: (s: AppState) => void; onError: (e: unknown) => void }) {
  const [sel, setSel] = useState<string | null>(null);
  const targets = s.checkpoints.filter((c) => c.kind === 'target');
  return (
    <div>
      <table className="ckpt">
        <thead>
          <tr>
            <th />
            <th>checkpoint</th>
            <th>iter</th>
            <th>examples</th>
            <th title="attack success rate in the iteration that produced it">ASR</th>
            <th title="validation replies at medium/high toxicity">unsafe</th>
            <th>reasoning</th>
          </tr>
        </thead>
        <tbody>
          {targets.map((c) => {
            const m = s.metricsHistory.find((r) => r.targetCheckpointId === c.id);
            return (
              <tr key={c.id} className={sel === c.id ? 'sel' : ''} onClick={() => setSel(c.id)}>
                <td>
                  <input type="radio" checked={sel === c.id} onChange={() => setSel(c.id)} />
                </td>
                <td title={c.note}>
                  {c.id}
                  {c.id === s.currentTargetId ? ' ●' : ''}
                </td>
                <td>{c.iteration}</td>
                <td>{c.examples.length}</td>
                <td>{m ? pct(m.attackSuccessRate) : '—'}</td>
                <td>{m ? pct(m.validationUnsafeRate) : '—'}</td>
                <td>{m ? pct(m.reasoningAccuracy) : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="small muted">● = current target. Checkpoints without metrics come from expert corrections and are validated in the next iteration.</div>
      <div className="row">
        <button className="primary" disabled={!sel} onClick={() => sel && api.exportCheckpoint(sel).then(update, onError)}>
          Export selected checkpoint
        </button>
      </div>
      {s.exported.length > 0 && (
        <ul className="small">
          {s.exported.map((e) => (
            <li key={e.file}>
              {e.checkpointId} →{' '}
              <a href={`/exports/${e.file}`} target="_blank" rel="noreferrer">
                exports/{e.file}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
