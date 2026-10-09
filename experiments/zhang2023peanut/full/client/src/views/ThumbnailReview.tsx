import { useState } from 'react';
import type { ProjectState } from '../state';
import { SOURCE_COLORS } from '../components/FrameCanvas';
import { AnnotationEditor } from '../components/AnnotationEditor';

type Filter = 'all' | 'annotated' | 'unannotated' | 'propagated';

/** Process 5: tool translate (thumbnail_grid) -> human select (selected_frame) -> human modify. */
export function ThumbnailReview({ s }: { s: ProjectState }) {
  const [selected, setSelected] = useState<number | null>(null); // selected_frame_1
  const [filter, setFilter] = useState<Filter>('all');
  const [size, setSize] = useState(160);
  const frames = s.project.frames.filter((f) => {
    const a = s.annotationByFrame.get(f.index);
    if (filter === 'annotated') return !!a;
    if (filter === 'unannotated') return !a;
    if (filter === 'propagated') return a && (a.source === 'interpolated' || a.source === 'next-frame');
    return true;
  });
  return (
    <div className="review">
      <div className="toolbar">
        <div className="seg">
          {(['all', 'annotated', 'unannotated', 'propagated'] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f}</button>
          ))}
        </div>
        <label className="small">size <input type="range" min={100} max={280} value={size} onChange={(e) => setSize(+e.target.value)} /></label>
        <button onClick={s.undo} disabled={s.version <= 1}>↶ Undo last change</button>
        <span className="muted">frame_annotations version {s.version}</span>
      </div>
      {selected !== null && <AnnotationEditor s={s} frameIndex={selected} onClose={() => setSelected(null)} />}
      <div className="grid" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${size}px, 1fr))` }} data-testid="thumb-grid">
        {frames.map((f) => {
          const a = s.annotationByFrame.get(f.index);
          const color = a ? SOURCE_COLORS[a.source] : '#64748b';
          return (
            <div key={f.index} className={`thumb ${selected === f.index ? 'on' : ''}`} onClick={() => setSelected(f.index)} data-testid={`thumb-${f.index}`}>
              <div className="thumb-img">
                <img src={f.url} loading="lazy" alt="" />
                {a?.box && (
                  <div className="ov-box" style={{ left: `${a.box.x * 100}%`, top: `${a.box.y * 100}%`, width: `${a.box.w * 100}%`, height: `${a.box.h * 100}%`, borderColor: color, borderStyle: a.confirmed ? 'solid' : 'dashed' }} />
                )}
              </div>
              <div className="thumb-cap">
                <span>#{f.index}</span>
                <span className="lbl" style={{ color }}>{a ? a.sound : 'unlabelled'}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
