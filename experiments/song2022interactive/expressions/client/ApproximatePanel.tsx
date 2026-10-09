import type { ApproximateMode } from '../shared/types';
import { APPROXIMATE_MODES } from '../shared/types';

const MODE_TEXT: Record<ApproximateMode, string> = {
  drop_edge: 'Drop an edge',
  drop_node: 'Drop a node',
  relax_label: 'Relax a label',
};

/** [human specify] -> (approximate_mode_1: instruction categorical), which starts Process 6 then Process 7. */
export function ApproximatePanel({ mode, setMode, onRun, busy, progress }: {
  mode: ApproximateMode;
  setMode: (m: ApproximateMode) => void;
  onRun: () => void;
  busy: boolean;
  progress: string | null;
}) {
  return (
    <div className="panel">
      <h3>Approximate matches</h3>
      <p className="muted small">Relax the query step by step (up to 3 rounds) and search again for graphs that almost match.</p>
      <div className="chips">
        {APPROXIMATE_MODES.map((m) => (
          <button key={m} className={mode === m ? 'chip on' : 'chip'} onClick={() => setMode(m)} disabled={busy}>{MODE_TEXT[m]}</button>
        ))}
      </div>
      <button className="primary" onClick={onRun} disabled={busy}>{busy ? 'Searching…' : 'Find approximate matches'}</button>
      {progress && <p className="progress">{progress}</p>}
    </div>
  );
}
