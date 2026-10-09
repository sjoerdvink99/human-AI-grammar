import { useEffect, useRef, useState } from 'react';
import type { ProjectState } from '../state';
import { SOURCE_COLORS } from '../components/FrameCanvas';
import { AnnotationEditor } from '../components/AnnotationEditor';

/**
 * Process 6: tool compose (annotated_video = original video with sound + box overlays)
 * -> human select (selected_frame by pausing / scrubbing) -> human modify.
 */
export function PlaybackReview({ s }: { s: ProjectState }) {
  const { project } = s;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0);
  const [editing, setEditing] = useState<number | null>(null); // selected_frame_2
  const fps = project.video.fps;
  const frameAt = (time: number) => Math.min(project.frames.length - 1, Math.max(0, Math.floor(time * fps)));
  const fi = frameAt(t);
  const a = s.annotationByFrame.get(fi);

  useEffect(() => {
    let raf = 0;
    const tick = () => {
      if (videoRef.current) setT(videoRef.current.currentTime);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const step = (d: number) => {
    const v = videoRef.current!;
    v.pause();
    v.currentTime = project.frames[Math.min(project.frames.length - 1, Math.max(0, fi + d))].time;
  };

  return (
    <div className="playback">
      <div className="player">
        <div className="frame-canvas">
          {project.video.url ? (
            <video ref={videoRef} src={project.video.url} controls preload="auto" data-testid="video" />
          ) : (
            <div className="muted">Original video not available.</div>
          )}
          {a?.box && (
            <div className="ov-box" style={{ left: `${a.box.x * 100}%`, top: `${a.box.y * 100}%`, width: `${a.box.w * 100}%`, height: `${a.box.h * 100}%`, borderColor: SOURCE_COLORS[a.source], pointerEvents: 'none' }}>
              <span className="ov-label" style={{ background: SOURCE_COLORS[a.source] }}>🔊 {a.sound}</span>
            </div>
          )}
          {a && !a.box && <div className="ov-banner">🔇 {a.sound}</div>}
        </div>
        <div className="row">
          <button onClick={() => step(-1)}>◀ frame</button>
          <button onClick={() => step(1)}>frame ▶</button>
          <span>Frame {fi} · {t.toFixed(2)} s · {a ? `${a.sound} (${a.source})` : 'unlabelled'}</span>
          <button className="primary" onClick={() => { videoRef.current?.pause(); setEditing(fi); }} data-testid="edit-here">✎ Edit this frame</button>
          <button onClick={s.undo} disabled={s.version <= 1}>↶ Undo</button>
        </div>
        <div className="strip">
          {project.frames.map((f) => {
            const fa = s.annotationByFrame.get(f.index);
            return (
              <div
                key={f.index}
                className={`cell ${f.index === fi ? 'cur' : ''}`}
                style={{ background: fa ? SOURCE_COLORS[fa.source] : '#334155' }}
                title={`#${f.index} ${fa?.sound ?? ''}`}
                onClick={() => { const v = videoRef.current; if (v) { v.pause(); v.currentTime = f.time; } }}
              />
            );
          })}
        </div>
      </div>
      {editing !== null && <AnnotationEditor s={s} frameIndex={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}
