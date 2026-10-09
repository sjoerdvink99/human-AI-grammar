// Process 11: history replay and branching.
import { useMemo, useState } from 'react';
import { usePage, useStore } from '../store.ts';
import { bbox } from '../pipeline.ts';
import { itemsToSvg, svgDataUrl } from '../raster.ts';
import type { HistoryEntry } from '../types.ts';

/** tool translate: history_data → timeline thumbnails */
function thumbnail(entry: HistoryEntry): string {
  const items = entry.items;
  const rect = items.length ? bbox(items) : { x: 0, y: 0, w: 100, h: 100 };
  const pad = 20;
  return svgDataUrl(
    itemsToSvg(items, { x: rect.x - pad, y: rect.y - pad, w: rect.w + 2 * pad, h: rect.h + 2 * pad }, { includeTags: true, background: '#fff' }),
  );
}

export function Timeline() {
  const page = usePage(); // tool extract: history_data is the page's recorded changes
  const branch = useStore((s) => s.branchFromMoment);
  const close = () => useStore.getState().set('timelineOpen', false);
  const [moment, setMoment] = useState(page.history.length - 1);
  const thumbs = useMemo(() => page.history.map(thumbnail), [page.history]);
  const m = Math.min(moment, page.history.length - 1);
  const entry = page.history[m];

  return (
    <div className="timeline">
      <div className="timeline-head">
        <strong>History replay</strong>
        <input type="range" min={0} max={page.history.length - 1} value={m} onChange={(e) => setMoment(+e.target.value)} />
        <span className="muted">
          {m + 1}/{page.history.length} · {entry?.label} · {entry && new Date(entry.t).toLocaleTimeString()}
        </span>
        <button className="primary" onClick={() => branch(m)} title="Create a new canvas page with the elements present at this moment">
          ⑂ Branch from this moment
        </button>
        <button onClick={close}>Close</button>
      </div>
      <div className="timeline-body">
        <div className="preview">{entry && <img src={thumbs[m]} alt="" />}</div>
        <div className="strip">
          {page.history.map((h, k) => (
            <button key={k} className={k === m ? 'thumb active' : 'thumb'} onClick={() => setMoment(k)} title={h.label}>
              <img src={thumbs[k]} alt="" />
              <span>
                {k + 1}. {h.label}
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
