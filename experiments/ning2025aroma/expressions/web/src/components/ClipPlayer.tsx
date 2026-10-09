// tool_5 execute (processes 6 and 7): plays clip_1, the [start, end] range of video_recipe_1.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { ClipSelection, PlaybackState } from '../../../shared/types';
import type { ClipController } from '../../../shared/playback';
import { fmt } from '../format';

export interface ClipPlayerHandle extends ClipController {}

export const ClipPlayer = forwardRef<ClipPlayerHandle, {
  videoUrl: string;
  duration: number;
  clip: ClipSelection | null;
  onState: (s: PlaybackState) => void;
  state: PlaybackState | null;
}>(function ClipPlayer({ videoUrl, duration, clip, onState, state }, ref) {
  const v = useRef<HTMLVideoElement>(null);
  const [rate, setRateState] = useState(1);
  const [now, setNow] = useState(0);

  const ctl: ClipController = {
    play: () => {
      const el = v.current!;
      if (clip && (el.currentTime >= clip.end - 0.05 || el.currentTime < clip.start)) el.currentTime = clip.start;
      el.play();
    },
    pause: () => v.current!.pause(),
    stop: () => { v.current!.pause(); if (clip) v.current!.currentTime = clip.start; },
    replay: () => { v.current!.currentTime = clip?.start ?? 0; v.current!.play(); },
    seekRelative: (s) => {
      const el = v.current!;
      const lo = clip?.start ?? 0, hi = clip?.end ?? duration;
      el.currentTime = Math.max(lo, Math.min(hi - 0.1, el.currentTime + s));
    },
    setRate: (r) => { v.current!.playbackRate = r; setRateState(r); },
    getRate: () => v.current!.playbackRate,
    setMuted: (m) => { v.current!.muted = m; },
    getState: () => (v.current!.paused ? (clip && v.current!.currentTime >= clip.end - 0.1 ? 'ended' : 'paused') : 'playing'),
  };
  useImperativeHandle(ref, () => ctl);

  // tool_5 execute for process 6: start the selected clip
  useEffect(() => {
    if (!clip || !v.current) return;
    const el = v.current;
    const go = () => { el.currentTime = clip.start; el.play().then(() => onState('playing')).catch(() => onState('paused')); };
    if (el.readyState >= 1) go(); else el.addEventListener('loadedmetadata', go, { once: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clip]);

  function onTime() {
    const el = v.current!;
    setNow(el.currentTime);
    if (clip && el.currentTime >= clip.end && !el.paused) {
      el.pause();
      onState('ended');
    }
  }

  return (
    <div className="clip-player">
      <video
        ref={v}
        src={videoUrl}
        controls
        playsInline
        onTimeUpdate={onTime}
        onPlay={() => onState('playing')}
        onPause={() => { if (!clip || v.current!.currentTime < clip.end) onState('paused'); }}
      />
      {clip && (
        <div className="clip-info">
          <div className="clip-bar">
            <div className="clip-range" style={{
              left: `${(clip.start / duration) * 100}%`,
              width: `${((clip.end - clip.start) / duration) * 100}%`,
            }} />
            <div className="clip-head" style={{ left: `${(now / duration) * 100}%` }} />
          </div>
          <div className="row small">
            <span className="tag">clip_1</span>
            <span>{fmt(clip.start)}–{fmt(clip.end)} (segment {clip.segment_id})</span>
            {state && <span className={`pstate pstate-${state}`}>{state}</span>}
            {rate !== 1 && <span className="muted">{rate.toFixed(2)}×</span>}
          </div>
          <p className="small">{clip.reason}</p>
        </div>
      )}
    </div>
  );
});
