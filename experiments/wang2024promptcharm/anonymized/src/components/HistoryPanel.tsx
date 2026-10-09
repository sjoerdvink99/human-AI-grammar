import { useState } from 'react';
import { svgDataUrl } from '../lib/attention';
import { composeBoard, type Facet } from '../lib/compose';
import type { HistoryRecord } from '../types';

/** r8* version history, and process 9: human select (r42*) -> tool_1 extract -> tool_1 compose (r46 board). */
export function HistoryPanel({ history, currentId, onSelect, onClear }: { history: HistoryRecord[]; currentId?: string; onSelect: (id: string) => void; onClear: () => void }) {
  const [chosen, setChosen] = useState<string[]>([]); // r42*
  const [facets, setFacets] = useState<Facet[]>(['image', 'prompt', 'attention']);
  const [board, setBoard] = useState<string | null>(null); // r46
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const toggleFacet = (f: Facet) => setFacets((fs) => (fs.includes(f) ? fs.filter((x) => x !== f) : [...fs, f]));

  const compose = async () => {
    setError(null);
    try {
      const records = history.filter((r) => chosen.includes(r.id));
      setBoard(await composeBoard(records, facets));
    } catch (e) {
      setError((e as Error).message ?? 'Could not compose board');
    }
  };

  return (
    <div className="panel history">
      <div className="row between">
        <h2>History</h2>
        {history.length > 0 && <button className="link" onClick={() => confirm('Clear the whole history?') && onClear()}>clear</button>}
      </div>
      {history.length === 0 && <p className="hint">Versions appear here.</p>}
      {history.length > 0 && (
        <div className="compare">
          <div className="row">
            {(['image', 'prompt', 'attention'] as Facet[]).map((f) => (
              <label key={f} className="check"><input type="checkbox" checked={facets.includes(f)} onChange={() => toggleFacet(f)} /> {f}</label>
            ))}
          </div>
          <button className="primary" disabled={!chosen.length || !facets.length} onClick={compose}>
            Compare {chosen.length || ''} selected
          </button>
          {error && <p className="error">{error}</p>}
        </div>
      )}
      <ol className="versions">
        {[...history].reverse().map((r) => (
          <li key={r.id} className={r.id === currentId ? 'current' : ''}>
            <input type="checkbox" checked={chosen.includes(r.id)} onChange={() => toggle(r.id)} title="Select for comparison" />
            <button className="version" onClick={() => onSelect(r.id)}>
              <img src={svgDataUrl(r.svg)} alt="" />
              <span>
                <strong>v{r.version}</strong> <em>{r.origin}</em> · {Math.round(r.alignment * 100)}%
                <small>{r.note ? `“${r.note}”` : r.prompt}</small>
              </span>
            </button>
          </li>
        ))}
      </ol>
      {board && (
        <div className="modal" onClick={() => setBoard(null)}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <div className="row between">
              <h2>Comparison</h2>
              <span>
                <a href={board} download="comparison.png">Download PNG</a>{' '}
                <button className="link" onClick={() => setBoard(null)}>close</button>
              </span>
            </div>
            <img src={board} alt="comparison board" />
          </div>
        </div>
      )}
    </div>
  );
}
