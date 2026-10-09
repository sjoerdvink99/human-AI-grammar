// process 6: [tool compose] r2* + r3* + r20* -> r25 (playback with overlays); [human select] -> r24_2 (playhead).
import { useEffect, useRef, useState } from 'react';
import type { AudioClip, Frame, Segment } from '../../../shared/types';
import { boxAt } from '../../../shared/tools';
import { FrameCanvas } from './FrameCanvas';
import { fmtTime } from '../colors';

interface Props {
  frames: Frame[];
  clips: AudioClip[];
  segments: Segment[];
  duration: number;
  aspect: number;
  time: number;
  onTime: (t: number) => void; // pausing/scrubbing selects r24
}

export function Player({ frames, clips, segments, duration, aspect, time, onTime }: Props) {
  const ctxRef = useRef<AudioContext | null>(null);
  const bufRef = useRef<AudioBuffer | null>(null);
  const srcRef = useRef<AudioBufferSourceNode | null>(null);
  const startRef = useRef({ ctxTime: 0, offset: 0 });
  const [playing, setPlaying] = useState(false);
  const [t, setT] = useState(time);
  const [loading, setLoading] = useState(true);

  // compose one audio buffer from the clip collection
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ctx = new AudioContext();
      ctxRef.current = ctx;
      const decoded = await Promise.all(clips.map(async (c) => {
        try { return await ctx.decodeAudioData(await (await fetch(c.url)).arrayBuffer()); } catch { return null; }
      }));
      const rate = decoded.find(Boolean)?.sampleRate ?? 16000;
      const buf = ctx.createBuffer(1, Math.max(1, Math.ceil(duration * rate)), rate);
      const out = buf.getChannelData(0);
      decoded.forEach((d, i) => { if (d) out.set(d.getChannelData(0).subarray(0, out.length - Math.floor(clips[i].start * rate)), Math.floor(clips[i].start * rate)); });
      if (!cancelled) { bufRef.current = buf; setLoading(false); }
    })();
    return () => { cancelled = true; srcRef.current?.stop(); ctxRef.current?.close(); };
  }, [clips, duration]);

  useEffect(() => { if (!playing) setT(time); }, [time, playing]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const ctx = ctxRef.current!;
      const now = startRef.current.offset + (ctx.currentTime - startRef.current.ctxTime);
      if (now >= duration) { pause(duration); return; }
      setT(now);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  function play() {
    const ctx = ctxRef.current, buf = bufRef.current;
    if (!ctx || !buf) return;
    ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buf; src.connect(ctx.destination);
    const offset = t >= duration - 0.05 ? 0 : t;
    src.start(0, offset);
    srcRef.current = src;
    startRef.current = { ctxTime: ctx.currentTime, offset };
    setPlaying(true);
  }
  function pause(at?: number) {
    srcRef.current?.stop(); srcRef.current = null;
    setPlaying(false);
    const ctx = ctxRef.current!;
    const now = at ?? startRef.current.offset + (ctx.currentTime - startRef.current.ctxTime);
    setT(now); onTime(now);
  }

  const frame = frames.reduce((best, f) => (f.time <= t + 1e-6 ? f : best), frames[0]);
  const overlays = segments.flatMap((s) => { const b = boxAt(s, t); return b ? [{ box: b, label: s.label, key: s.id }] : []; });

  return (
    <div className="player">
      {frame && <FrameCanvas src={frame.url} aspect={aspect} suggestions={[]} annotations={[]} overlays={overlays} />}
      <div className="row controls">
        <button className="primary" disabled={loading} onClick={() => (playing ? pause() : play())}>{loading ? 'Loading audio…' : playing ? '❚❚ Pause' : '▶ Play'}</button>
        <input type="range" min={0} max={duration} step={0.01} value={t} style={{ flex: 1 }}
          onChange={(e) => { const v = Number(e.target.value); if (playing) pause(v); setT(v); onTime(v); }} />
        <span className="mono">{fmtTime(t)} / {fmtTime(duration)}</span>
      </div>
      <div className="muted small">Active: {overlays.length ? overlays.map((o) => o.label).join(', ') : '—'}. Pause to set the time used by the segment editor.</div>
    </div>
  );
}
