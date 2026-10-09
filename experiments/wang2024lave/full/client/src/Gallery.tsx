import { useMemo, useRef, useState } from 'react';
import { api, AppState, fmt, frameUrl, Video } from './api';

interface Props {
  state: AppState;
  act: (p: Promise<AppState>) => Promise<void>;
  onError: (e: unknown) => void;
}

/** gallery_1 / gallery_2 / gallery_3 — process 1 (compose), 7 (ranked order), 8 (select and add). */
export default function Gallery({ state, act, onError }: Props) {
  const [selected, setSelected] = useState<Set<number>>(new Set()); // selected_video_ids_1
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const byId = useMemo(() => new Map(state.videos.map((v) => [v.id, v])), [state.videos]);
  const ordered = state.gallery.order.map((id) => byId.get(id)).filter((v): v is Video => !!v);
  const inTimeline = new Set(state.timeline.clips.map((c) => c.videoId));
  const ready = ordered.filter((v) => v.status === 'ready');
  const selectable = ready.filter((v) => !inTimeline.has(v.id));
  const validSelected = [...selected].filter((id) => selectable.some((v) => v.id === id));

  const toggle = (id: number) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const uploadFiles = async (files: File[]) => {
    const vids = files.filter((f) => f.type.startsWith('video/'));
    if (!vids.length) return onError('Choose video files (mp4, mov, webm…)');
    setUploading(true);
    await act(api.upload(vids));
    setUploading(false);
  };

  const addToTimeline = async () => {
    await act(api.post('/api/timeline/add', { videoIds: validSelected }));
    setSelected(new Set());
  };

  return (
    <section
      className={`panel gallery ${dragOver ? 'dragover' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragOver(false);
        uploadFiles([...e.dataTransfer.files]);
      }}
    >
      <div className="panel-head">
        <h2>Gallery</h2>
        <span className="muted">{state.videos.length} videos</span>
        <div className="spacer" />
        <button onClick={() => fileInput.current?.click()} disabled={uploading}>
          {uploading ? 'Uploading…' : 'Upload footage'}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="video/*"
          multiple
          hidden
          onChange={(e) => {
            uploadFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>

      <div className="gallery-tools">
        <label className="check">
          <input
            type="checkbox"
            checked={selectable.length > 0 && validSelected.length === selectable.length}
            onChange={(e) => setSelected(e.target.checked ? new Set(selectable.map((v) => v.id)) : new Set())}
            disabled={!selectable.length}
          />
          Select all
        </label>
        <button className="primary" disabled={!validSelected.length} onClick={addToTimeline}>
          Add {validSelected.length || ''} to timeline
        </button>
        {state.gallery.ranked && (
          <div className="ranked-banner">
            Sorted by relevance to <b>“{state.gallery.query}”</b>
            <button className="link" onClick={() => act(api.post('/api/gallery/reset'))}>
              Show original order
            </button>
          </div>
        )}
      </div>

      {!ordered.length && (
        <div className="empty">
          <p>Drop video files here or use <b>Upload footage</b>.</p>
          <p className="muted">
            Each video is sampled at one frame per second. Every frame gets a caption, and each video gets a title and a summary.
          </p>
        </div>
      )}

      <div className="cards">
        {ordered.map((v, rank) => {
          const included = inTimeline.has(v.id);
          const isSel = selected.has(v.id) && !included;
          const score = state.gallery.ranked ? state.gallery.scores?.[v.id] : undefined;
          return (
            <div
              key={v.id}
              className={`card ${included ? 'included' : ''} ${isSel ? 'selected' : ''} ${v.status !== 'ready' ? 'pending' : ''}`}
              onClick={() => v.status === 'ready' && !included && toggle(v.id)}
            >
              <div className="thumb">
                {v.frameCount > 0 ? (
                  <img src={frameUrl(v.id, Math.floor(v.frameCount / 2))} alt="" loading="lazy" />
                ) : (
                  <div className="thumb-placeholder" />
                )}
                <span className="vid-id">#{v.id}</span>
                {v.duration > 0 && <span className="duration">{fmt(v.duration)}</span>}
                {state.gallery.ranked && score !== undefined && (
                  <span className="rank">
                    {rank + 1} · {Math.max(0, score * 100).toFixed(0)}%
                  </span>
                )}
                {included && <span className="badge">In timeline</span>}
                {v.status === 'ready' && !included && (
                  <input type="checkbox" className="card-check" checked={isSel} readOnly />
                )}
                {v.summary && (
                  <div className="summary-hover">
                    <b>{v.title}</b>
                    <p>{v.summary}</p>
                  </div>
                )}
              </div>
              <div className="card-body">
                <div className="title" title={v.title}>
                  {v.title}
                </div>
                {v.status !== 'ready' && v.status !== 'error' && (
                  <div className="status">
                    <span className="spinner" /> {v.progress ?? v.status}
                  </div>
                )}
                {v.status === 'error' && (
                  <div className="status error" title={v.error}>
                    Failed.{' '}
                    <button className="link" onClick={(e) => (e.stopPropagation(), act(api.post(`/api/videos/${v.id}/reprocess`)))}>
                      Retry
                    </button>
                  </div>
                )}
              </div>
              <button
                className="card-delete"
                title="Delete footage"
                onClick={(e) => {
                  e.stopPropagation();
                  if (confirm(`Delete “${v.title}” from the project?`)) act(api.del(`/api/videos/${v.id}`));
                }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
