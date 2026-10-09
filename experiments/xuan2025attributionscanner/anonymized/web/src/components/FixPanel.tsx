// Process 5 trigger and its result: model versions r3_1, r3_2, … with weights and accuracy.
import type { DatasetSummary } from '../api';
import { pct } from '../api';

export function FixPanel({
  ds,
  current,
  spuriousCount,
  busy,
  onFix,
  onUse,
}: {
  ds: DatasetSummary;
  current: number;
  spuriousCount: number;
  busy: boolean;
  onFix: () => void;
  onUse: (v: number) => void;
}) {
  return (
    <section className="fix">
      <div className="row">
        <h3>Model versions</h3>
        <span className="spacer" />
        <button className="primary" disabled={busy || spuriousCount === 0} onClick={onFix}
          title={spuriousCount ? '' : 'Annotate at least one cluster as a spurious cue first'}>
          Fix &amp; retrain from v{current} ({spuriousCount} spurious annotation{spuriousCount === 1 ? '' : 's'})
        </button>
      </div>
      <table className="versions">
        <thead>
          <tr>
            <th>Version</th>
            <th>Audit accuracy</th>
            {ds.concepts.map((c) => <th key={c} className="rot"><span>{c}</span></th>)}
            <th />
          </tr>
        </thead>
        <tbody>
          {ds.models.map((m) => {
            const run = ds.runs.find((r) => r.modelVersion === m.version);
            return (
              <tr key={m.version} className={m.version === current ? 'sel' : ''}>
                <td>v{m.version}{m.parent ? <small> ← v{m.parent}</small> : null}</td>
                <td>{run ? pct(run.accuracy) : <span className="muted">not analysed</span>}</td>
                {m.weights.map((w, k) => (
                  <td key={k} title={`${ds.concepts[k]}: ${w.toFixed(2)}`}>
                    <div className="wbar"><i style={{ height: `${w * 100}%` }} /></div>
                  </td>
                ))}
                <td><button onClick={() => onUse(m.version)} disabled={busy}>{m.version === current ? 'Viewing' : 'View'}</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {(() => {
        const last = ds.models[ds.models.length - 1];
        if (!last?.trainLog) return null;
        return (
          <details>
            <summary>Last training (v{last.version}): {last.trainLog.selected.length} images selected and masked</summary>
            <div className="aug">
              {last.trainLog.augmented.map((f, i) => (
                <img key={f} src={`/augmented/${ds.name}/${f}`} alt={`augmented ${last.trainLog!.selected[i]}`} title={last.trainLog!.selected[i]} />
              ))}
            </div>
          </details>
        );
      })()}
    </section>
  );
}
