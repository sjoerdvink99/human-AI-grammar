import { useEffect, useRef } from 'react';
import type { VideoExcerpt as Excerpt } from '../../../server/types.ts';
import { fmt } from '../api.ts';

/** Plays simulation_video_1 between excerpt.start and excerpt.end (video_excerpt_1). */
export function ExcerptPlayer({ sessionId, excerpt, autoPlay = false, className }: { sessionId: string; excerpt: Excerpt; autoPlay?: boolean; className?: string }) {
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = v.current;
    if (!el) return;
    const seek = () => {
      el.currentTime = excerpt.start;
      if (autoPlay) el.play().catch(() => {});
    };
    if (el.readyState >= 1) seek();
    else el.addEventListener('loadedmetadata', seek, { once: true });
    const stop = () => {
      if (el.currentTime >= excerpt.end) {
        el.pause();
        el.currentTime = excerpt.end;
      }
      if (el.currentTime < excerpt.start - 0.5) el.currentTime = excerpt.start;
    };
    el.addEventListener('timeupdate', stop);
    return () => el.removeEventListener('timeupdate', stop);
  }, [excerpt.start, excerpt.end, autoPlay]);
  return (
    <div>
      <video
        ref={v}
        className={className}
        src={`/files/${sessionId}/video.mp4`}
        muted
        playsInline
        controls
        style={{ width: '100%', borderRadius: 8, background: '#000' }}
        onPlay={(e) => {
          const el = e.currentTarget;
          if (el.currentTime >= excerpt.end - 0.1) el.currentTime = excerpt.start;
        }}
      />
      <div className="small muted">Clip {fmt(excerpt.start)}–{fmt(excerpt.end)} ({Math.round(excerpt.end - excerpt.start)} s)</div>
    </div>
  );
}
