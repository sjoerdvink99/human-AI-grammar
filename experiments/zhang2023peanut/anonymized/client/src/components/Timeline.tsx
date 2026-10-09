// process 5: [tool translate] r2* + r20* -> r23 (timeline view); [human select] -> r24 (time);
// edge dragging is part of [human modify] -> r20_2.
import { useRef, useState } from 'react';
import type { Annotation, Frame, Segment } from '../../../shared/types';
import { colorFor, fmtTime } from '../colors';

interface Props {
  duration: number;
  frames: Frame[];
  segments: Segment[];
  annotations: Annotation[];
  selectedTime: number;
  currentTime: number;
  selectedSegId: string | null;
  onSelectTime: (t: number) => void;
  onSelectSegment: (id: string) => void;
  onResize: (id: string, start: number, end: number) => void;
}

const LANE = 22, THUMB_H = 44, AXIS = 16;

export function Timeline({ duration, frames, segments, annotations, selectedTime, currentTime, selectedSegId, onSelectTime, onSelectSegment, onResize }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ id: string; edge: 'start' | 'end'; start: number; end: number } | null>(null);
  const tracks = [...new Set([...segments.map((s) => s.trackId), ...annotations.map((a) => a.trackId)])];
  const trackLabel = (t: string) => segments.find((s) => s.trackId === t)?.label ?? annotations.find((a) => a.trackId === t)?.label ?? '';
  const height = AXIS + THUMB_H + Math.max(1, tracks.length) * LANE + 8;
  const x = (t: number) => `${(t / duration) * 100}%`;
  const timeAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect();
    return Math.max(0, Math.min(duration, ((clientX - r.left) / r.width) * duration));
  };
  const step = Math.max(1, Math.ceil(frames.length / 40));
  const thumbs = frames.filter((_, i) => i % step === 0);
  const ticks = Array.from({ length: 11 }, (_, i) => (i * duration) / 10);

  return (
    <div className="timeline-wrap">
      <div className="lane-labels" style={{ paddingTop: AXIS + THUMB_H }}>
        {tracks.map((t) => <div key={t} style={{ height: LANE }} title={t}><span className="dot" style={{ background: colorFor(trackLabel(t)) }} />{trackLabel(t)} <span className="muted">{t.slice(-4)}</span></div>)}
      </div>
      <div
        ref={ref}
        className="timeline"
        style={{ height }}
        onPointerDown={(e) => { if (!drag) onSelectTime(timeAt(e.clientX)); }}
        onPointerMove={(e) => {
          if (!drag) return;
          const t = timeAt(e.clientX);
          setDrag(drag.edge === 'start' ? { ...drag, start: Math.min(t, drag.end - 0.05) } : { ...drag, end: Math.max(t, drag.start + 0.05) });
        }}
        onPointerUp={() => { if (drag) { onResize(drag.id, drag.start, drag.end); setDrag(null); } }}
      >
        {ticks.map((t) => <span key={t} className="tick" style={{ left: x(t) }}>{fmtTime(t)}</span>)}
        <div className="thumbs" style={{ top: AXIS, height: THUMB_H }}>
          {thumbs.map((f) => <img key={f.index} src={f.url} style={{ left: x(f.time), width: `${((step * (frames[1]?.time ?? duration)) / duration) * 100}%` }} alt="" />)}
        </div>
        {tracks.map((t, li) => (
          <div key={t} className="lane" style={{ top: AXIS + THUMB_H + li * LANE, height: LANE }}>
            {segments.filter((s) => s.trackId === t).map((s) => {
              const live = drag?.id === s.id ? drag : s;
              return (
                <div
                  key={s.id}
                  className={`bar ${selectedSegId === s.id ? 'selected' : ''}`}
                  style={{ left: x(live.start), width: `${((live.end - live.start) / duration) * 100}%`, background: colorFor(s.label) }}
                  title={`${s.label} ${fmtTime(s.start)}–${fmtTime(s.end)} (${s.source})`}
                  onPointerDown={(e) => { e.stopPropagation(); onSelectSegment(s.id); onSelectTime(timeAt(e.clientX)); }}
                >
                  <span className="edge l" onPointerDown={(e) => { e.stopPropagation(); onSelectSegment(s.id); (e.currentTarget.parentElement!.parentElement!.parentElement as HTMLElement).setPointerCapture(e.pointerId); setDrag({ id: s.id, edge: 'start', start: s.start, end: s.end }); }} />
                  <span className="bar-label">{s.label}</span>
                  <span className="edge r" onPointerDown={(e) => { e.stopPropagation(); onSelectSegment(s.id); (e.currentTarget.parentElement!.parentElement!.parentElement as HTMLElement).setPointerCapture(e.pointerId); setDrag({ id: s.id, edge: 'end', start: s.start, end: s.end }); }} />
                </div>
              );
            })}
            {annotations.filter((a) => a.trackId === t).map((a) => <span key={a.id} className="key" style={{ left: x(a.time) }} title={`keyframe ${fmtTime(a.time)}`} />)}
          </div>
        ))}
        <div className="cursor current" style={{ left: x(currentTime) }} />
        <div className="cursor selected" style={{ left: x(selectedTime) }} />
      </div>
    </div>
  );
}
