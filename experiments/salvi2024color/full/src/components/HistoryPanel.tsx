import type { HistoryEntry } from '../types';
import { Gradient } from './Gradient';

/** Earlier versions of the working curve, kept so the designer can compare and revert. */
export function HistoryPanel({ history, onRestore, onClear }: { history: HistoryEntry[]; onRestore: (h: HistoryEntry) => void; onClear: () => void }) {
  return (
    <div className="panel compact">
      <div className="panel-head">
        <h2>Versions</h2>
        {history.length > 0 && <button className="link" onClick={onClear}>clear</button>}
      </div>
      {history.length === 0 && <p className="empty">No versions yet.</p>}
      <ul className="history">
        {history.map((h) => (
          <li key={h.id}>
            <button onClick={() => onRestore(h)} title="Restore this version">
              <Gradient colormap={h.colormap} height={14} />
              <span>{h.label}</span>
              <time>{new Date(h.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
