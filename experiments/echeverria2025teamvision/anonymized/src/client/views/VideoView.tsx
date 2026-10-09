// r17 — session video, kept in sync with the timeline playhead.
import { useEffect, useRef } from 'react';
import { fmtTime } from '../util.ts';

export function VideoView({ video, playhead, setPlayhead }: { video: string | null; playhead: number; setPlayhead: (t: number) => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (v && Math.abs(v.currentTime - playhead) > 0.6) v.currentTime = playhead;
  }, [playhead]);
  return (
    <div className="card video">
      <div className="card-title">Video (r17) · {fmtTime(playhead)}</div>
      {video ? (
        <video ref={ref} src={`/files/${video}`} controls onTimeUpdate={(e) => setPlayhead(+e.currentTarget.currentTime.toFixed(1))} />
      ) : (
        <div className="placeholder">No session video uploaded. The playhead still drives the other views.</div>
      )}
    </div>
  );
}
