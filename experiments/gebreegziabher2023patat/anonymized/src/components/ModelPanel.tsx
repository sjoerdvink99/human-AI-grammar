import { lfLabel } from '../core/lf';
import type { AppState } from '../state';

/** Shows r7 (weights), r8 distribution, and the history of process-2 rounds. */
export function ModelPanel({ state: s }: { state: AppState }) {
  const w = s.weights;
  const labels = s.schema?.labels ?? [];
  const codeById = new Map(s.selected.map((l) => [l.id, l.code]));
  const dist = labels.map((l) => s.predictions.filter((p) => !p.abstain && p.label === l).length);
  const abstain = s.predictions.filter((p) => p.abstain).length;
  const maxD = Math.max(1, ...dist, abstain);

  const items = w ? w.lfIds.map((id, j) => ({ id, code: codeById.get(id) ?? id, w: w.lfWeights[j] })).sort((a, b) => b.w - a.w) : [];
  const maxW = Math.max(1, ...items.map((i) => Math.abs(i.w)));

  return (
    <div className="panel">
      {!w && <p className="muted">Run the pipeline to train the label model.</p>}
      {w && (
        <>
          <h3>Predictions</h3>
          <div className="bars">
            {labels.map((l, i) => (
              <div key={l} className="barrow">
                <span className="pill" data-label={l}>{l}</span>
                <span className="bar" data-label={l}><span style={{ width: `${(dist[i] / maxD) * 100}%` }} /></span>
                <span className="small">{dist[i]}</span>
              </div>
            ))}
            <div className="barrow">
              <span className="muted small">no LF fires</span>
              <span className="bar grey"><span style={{ width: `${(abstain / maxD) * 100}%` }} /></span>
              <span className="small">{abstain}</span>
            </div>
          </div>

          <h3>LF weights <span className="muted small">trained on {w.trainedOn} labelled rows</span></h3>
          <p className="small muted">Each LF adds its weight to the class it votes for. Weights start at 1 and move with your labels.</p>
          <div className="bars">
            {items.map((it) => {
              const lab = lfLabel(it.code) ?? '';
              return (
                <div key={it.id} className="barrow" title={it.code}>
                  <code className="small ell">{it.code.replace(/^when\s+/, '')}</code>
                  <span className="bar" data-label={lab}><span style={{ width: `${(Math.max(0, it.w) / maxW) * 100}%` }} /></span>
                  <span className="small">{it.w.toFixed(2)}</span>
                </div>
              );
            })}
          </div>
          <p className="small muted">Class bias: {w.labels.map((l, i) => `${l} ${w.bias[i].toFixed(2)}`).join(' · ')}</p>
        </>
      )}

      <h3>Rounds</h3>
      {!s.rounds.length && <p className="muted small">No runs yet.</p>}
      {s.rounds.length > 0 && (
        <table className="mini">
          <thead><tr><th>#</th><th>time</th><th>trigger</th><th>labelled</th><th>LFs</th><th>coverage</th><th>acc. on labels</th></tr></thead>
          <tbody>
            {[...s.rounds].reverse().map((r) => (
              <tr key={r.round}>
                <td>{r.round}</td><td>{r.at}</td><td>{r.trigger}</td><td>{r.labeled}</td>
                <td>{r.selected}/{r.candidates}</td>
                <td>{(r.coverage * 100).toFixed(0)}%</td>
                <td>{r.accuracy === null ? 'n/a' : `${(r.accuracy * 100).toFixed(0)}%`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
