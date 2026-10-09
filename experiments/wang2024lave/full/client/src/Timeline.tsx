import { useEffect, useMemo, useState } from 'react';
import { api, AppState, clipSeconds, fmt, frameUrl } from './api';

interface Props {
  state: AppState;
  act: (p: Promise<AppState>) => Promise<void>;
  onOpenTrim: (videoId: number) => void;
  onPreview: () => void;
  previewBusy: boolean;
}

const PX_PER_SECOND = 8;

/** timeline_n — processes 10 (drag & drop), 11 (double-click to trim), 13 (remove), 14 (undo), 15 (play). */
export default function TimelineView({ state, act, onOpenTrim, onPreview, previewBusy }: Props) {
  const clips = state.timeline.clips;
  const videos = useMemo(() => new Map(state.videos.map((v) => [v.id, v])), [state.videos]);
  const [selected, setSelected] = useState<Set<number>>(new Set()); // removed_video_ids_1
  const [dragId, setDragId] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);

  const total = clips.reduce((s, c) => s + clipSeconds(c, videos.get(c.videoId)), 0);
  const validSel = [...selected].filter((id) => clips.some((c) => c.videoId === id));

  const removeSelected = () => {
    if (!validSel.length) return;
    act(api.post('/api/timeline/remove', { videoIds: validSel }));
    setSelected(new Set());
  };
  const undo = () => act(api.post('/api/timeline/undo'));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && validSel.length) {
        e.preventDefault();
        removeSelected();
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && state.canUndo) {
        e.preventDefault();
        undo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const drop = (index: number) => {
    if (dragId === null) return;
    const order = clips.map((c) => c.videoId).filter((id) => id !== dragId);
    const from = clips.findIndex((c) => c.videoId === dragId);
    order.splice(index > from ? index - 1 : index, 0, dragId);
    act(api.post('/api/timeline/reorder', { order }));
    setDragId(null);
    setDropIndex(null);
  };

  return (
    <section className="timeline">
      <div className="panel-head">
        <h2>Timeline</h2>
        <span className="muted">
          {clips.length} clips · {fmt(total)}
        </span>
        <div className="spacer" />
        <span className="muted small hint">Drag to reorder · double-click a clip to trim · click to select</span>
        <button onClick={undo} disabled={!state.canUndo} title={`Undo: ${state.lastEdit} (Ctrl/⌘+Z)`}>
          ↶ Undo
        </button>
        <button onClick={removeSelected} disabled={!validSel.length}>
          Delete {validSel.length || ''}
        </button>
        <button onClick={() => act(api.post('/api/timeline/clear'))} disabled={!clips.length}>
          Clear all
        </button>
        <button className="primary" onClick={onPreview} disabled={!clips.length || previewBusy}>
          {previewBusy ? 'Rendering…' : '▶ Play'}
        </button>
      </div>
      <div
        className="track"
        onDragOver={(e) => {
          e.preventDefault();
          if (dropIndex === null) setDropIndex(clips.length);
        }}
        onDrop={(e) => {
          e.preventDefault();
          drop(dropIndex ?? clips.length);
        }}
        onClick={(e) => e.target === e.currentTarget && setSelected(new Set())}
      >
        {!clips.length && <div className="empty">Select videos in the gallery and click “Add to timeline”.</div>}
        {clips.map((c, i) => {
          const v = videos.get(c.videoId);
          const secs = clipSeconds(c, v);
          const trimmed = v && (c.startFrame > 0 || c.endFrame < v.frameCount - 1);
          return (
            <div
              key={c.videoId}
              className={`clip ${selected.has(c.videoId) ? 'selected' : ''} ${dragId === c.videoId ? 'dragging' : ''} ${
                dropIndex === i ? 'drop-before' : ''
              } ${dropIndex === clips.length && i === clips.length - 1 ? 'drop-after' : ''}`}
              style={{ width: Math.max(110, Math.min(320, secs * PX_PER_SECOND)) }}
              draggable
              onDragStart={(e) => {
                setDragId(c.videoId);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', String(c.videoId));
              }}
              onDragEnd={() => {
                setDragId(null);
                setDropIndex(null);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                setDropIndex(e.clientX < r.left + r.width / 2 ? i : i + 1);
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                drop(dropIndex ?? i);
              }}
              onClick={(e) =>
                setSelected((s) => {
                  const n = new Set(e.metaKey || e.ctrlKey || e.shiftKey ? s : []);
                  s.has(c.videoId) && (e.metaKey || e.ctrlKey || e.shiftKey) ? n.delete(c.videoId) : n.add(c.videoId);
                  return n;
                })
              }
              onDoubleClick={() => onOpenTrim(c.videoId)}
              title={v?.summary}
            >
              <div className="clip-thumbs">
                {v &&
                  [c.startFrame, Math.round((c.startFrame + c.endFrame) / 2), c.endFrame].map((f, k) => (
                    <img key={k} src={frameUrl(v.id, f)} alt="" draggable={false} />
                  ))}
              </div>
              <div className="clip-info">
                <span className="clip-index">{i + 1}</span>
                <span className="clip-title">{v?.title ?? `#${c.videoId}`}</span>
                <span className="clip-dur">
                  {trimmed && '✂ '}
                  {fmt(secs)}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
