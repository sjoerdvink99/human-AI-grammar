import { useState } from 'react';
import type { Visual } from '../../shared/types.ts';
import type { Slot } from '../api.ts';
import { VisualImg } from './VisualImg.tsx';

/** A generated collection with per-item loading/error state and a [human select] control. */
export function CandidateGrid({
  slots,
  onChoose,
  chooseLabel = 'Use this',
  chosenId,
  columns = 3,
}: {
  slots: Slot[];
  onChoose: (v: Visual) => void;
  chooseLabel?: string;
  chosenId?: string | null;
  columns?: number;
}) {
  const [zoom, setZoom] = useState<Visual | null>(null);
  if (!slots.length) return null;
  return (
    <>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
        {slots.map((s, i) => (
          <div key={i} className={`cand ${s.status === 'done' && s.visual.id === chosenId ? 'chosen' : ''}`}>
            {s.status === 'loading' && (
              <div className="placeholder">
                <div className="spinner" />
                <span>drawing…</span>
              </div>
            )}
            {s.status === 'error' && <div className="placeholder err" title={s.error}>failed: {s.error.slice(0, 80)}</div>}
            {s.status === 'done' && (
              <>
                <button className="imgbtn" onClick={() => setZoom(s.visual)} title="Enlarge">
                  <VisualImg visual={s.visual} />
                </button>
                <button className="small primary" onClick={() => onChoose(s.visual)}>
                  {chooseLabel}
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      {zoom && (
        <div className="modal" onClick={() => setZoom(null)}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <VisualImg visual={zoom} />
            <div className="row">
              <button className="primary" onClick={() => { onChoose(zoom); setZoom(null); }}>{chooseLabel}</button>
              <button onClick={() => setZoom(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function CountPicker({ n, setN }: { n: number; setN: (n: number) => void }) {
  return (
    <label className="count">
      candidates
      <select value={n} onChange={(e) => setN(Number(e.target.value))}>
        {[1, 2, 3, 4].map((k) => (
          <option key={k}>{k}</option>
        ))}
      </select>
    </label>
  );
}
