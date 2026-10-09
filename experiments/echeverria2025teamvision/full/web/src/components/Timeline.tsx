import { useRef, useState } from 'react';
import type { Interval, Session, SpeechSegment } from '../../../server/types.ts';
import { fmt } from '../api.ts';
import { PHASE_COLORS, actionInterval, phaseIntervals } from '../intervals.ts';

/**
 * Process 8 — [human select]: the educator picks a phase (band), a tagged action (marker) or a
 * timeframe (drag across the timeline) → interval_1.
 */
export function Timeline({ session, speech, interval, onSelect }: {
  session: Session;
  speech: SpeechSegment[];
  interval: Interval;
  onSelect: (iv: Interval) => void;
}) {
  const W = 1000, L = 70, R = 10;
  const dur = Math.max(1, session.duration ?? 1);
  const x = (t: number) => L + ((W - L - R) * t) / dur;
  const tAt = (clientX: number) => {
    const r = svg.current!.getBoundingClientRect();
    const px = ((clientX - r.left) / r.width) * W;
    return Math.max(0, Math.min(dur, ((px - L) / (W - L - R)) * dur));
  };
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const phases = phaseIntervals(session);
  const actions = session.eventTags.filter((t) => t.kind === 'action');
  const rowY = 86;
  const H = rowY + session.students.length * 14 + 6;
  const step = dur > 600 ? 120 : dur > 240 ? 60 : 30;

  return (
    <div className="timeline card">
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        onPointerDown={(e) => {
          if ((e.target as Element).closest('.phase,.action')) return;
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          const t = tAt(e.clientX);
          setDrag({ a: t, b: t });
        }}
        onPointerMove={(e) => drag && setDrag({ ...drag, b: tAt(e.clientX) })}
        onPointerUp={() => {
          if (drag && Math.abs(drag.b - drag.a) >= 3) {
            const start = Math.min(drag.a, drag.b), end = Math.max(drag.a, drag.b);
            onSelect({ kind: 'timeframe', start: Math.round(start), end: Math.round(end), label: `Timeframe ${fmt(start)}–${fmt(end)}` });
          }
          setDrag(null);
        }}
      >
        {/* axis */}
        {Array.from({ length: Math.floor(dur / step) + 1 }, (_, i) => i * step).map((t) => (
          <g key={t}>
            <line x1={x(t)} x2={x(t)} y1={14} y2={H} stroke="#f1f3f5" />
            <text x={x(t)} y={10} textAnchor="middle" className="tl-axis">{fmt(t)}</text>
          </g>
        ))}
        <text x={0} y={36} className="tl-axis">Phases</text>
        <text x={0} y={66} className="tl-axis">Actions</text>
        {/* selected interval */}
        {interval.kind !== 'whole' && (
          <rect x={x(interval.start)} y={14} width={Math.max(2, x(interval.end) - x(interval.start))} height={H - 14} fill="#1c7ed6" opacity={0.12} stroke="#1c7ed6" />
        )}
        {phases.map((p, i) => (
          <g key={p.tagId} className="phase" onClick={() => onSelect(p)}>
            <rect x={x(p.start)} y={20} width={Math.max(1, x(p.end) - x(p.start))} height={26} rx={4} fill={PHASE_COLORS[i % PHASE_COLORS.length]}
              stroke={interval.tagId === p.tagId ? '#1c7ed6' : '#fff'} strokeWidth={interval.tagId === p.tagId ? 2 : 1} />
            <text x={x(p.start) + 5} y={37} className="tl-text">{p.label}</text>
            <title>{p.label}: {fmt(p.start)}–{fmt(p.end)} (click to filter)</title>
          </g>
        ))}
        {actions.map((t) => {
          const notes = session.observationNotes.filter((n) => n.tagId === t.id);
          const sel = interval.tagId === t.id;
          return (
            <g key={t.id} className="action" onClick={() => onSelect(actionInterval(session, t))}>
              <path d={`M${x(t.t)},52 l8,10 l-8,10 l-8,-10 z`} fill={sel ? '#1c7ed6' : notes.length ? '#495057' : '#adb5bd'} />
              <title>{fmt(t.t)} {t.label}{notes.map((n) => `\n• ${n.text}`).join('')}</title>
            </g>
          );
        })}
        {/* speech activity strips (context for picking timeframes) */}
        {session.students.map((s, i) => (
          <g key={s.id}>
            <text x={0} y={rowY + i * 14 + 9} className="tl-axis">{s.name}</text>
            {speech.filter((g) => g.student === s.id).map((g, j) => (
              <rect key={j} x={x(g.start)} y={rowY + i * 14} width={Math.max(1, x(g.end) - x(g.start))} height={10} fill={s.color} opacity={0.7} />
            ))}
          </g>
        ))}
        {drag && (
          <rect x={x(Math.min(drag.a, drag.b))} y={14} width={Math.abs(x(drag.b) - x(drag.a))} height={H - 14} fill="#1c7ed6" opacity={0.2} />
        )}
      </svg>
      <div className="small muted">Click a phase or an action marker, or drag across the timeline to choose a timeframe.</div>
    </div>
  );
}
