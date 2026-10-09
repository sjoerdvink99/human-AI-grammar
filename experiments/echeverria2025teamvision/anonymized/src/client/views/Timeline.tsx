// Overview timeline: the surface for P1 (assign labels) and P8 (brush a window -> r18).
import { useMemo, useRef, useState } from 'react';
import type { LabelRecord, SessionState, TimeSelection } from '../../shared/types.ts';
import { ACT_COLORS, fmtTime, useWidth } from '../util.ts';

interface Props {
  s: SessionState;
  participants: string[];
  color: (p: string) => string;
  duration: number;
  playhead: number;
  setPlayhead: (t: number) => void;
  selection: TimeSelection | null;
  onSelect: (s: TimeSelection | null) => void;
  armed: string | null;
  onAssign: (t: number) => void;
  onSelectLabel: (l: LabelRecord) => void;
}

const LEFT = 60;
const TRACK = 22;

export function Timeline({ s, participants, color, duration, playhead, setPlayhead, selection, onSelect, armed, onAssign, onSelectLabel }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ x0: number; x1: number } | null>(null);
  const plotW = width - LEFT - 10;
  const x = (t: number) => LEFT + (t / duration) * plotW;
  const tOf = (px: number) => Math.max(0, Math.min(duration, ((px - LEFT) / plotW) * duration));
  const height = 34 + participants.length * TRACK + 26;
  const labelsY = 20;

  const speech = useMemo(() => {
    const m: Record<string, { start: number; end: number }[]> = {};
    for (const f of s.audioFeatures) {
      if (!f.speaking) continue;
      const arr = (m[f.participant] ??= []);
      const last = arr[arr.length - 1];
      if (last && Math.abs(last.end - f.t) < 1e-6) last.end = f.t + 0.5;
      else arr.push({ start: f.t, end: f.t + 0.5 });
    }
    return m;
  }, [s.audioFeatures]);
  const act = useMemo(() => new Map(s.utteranceLabels.map((l) => [l.utteranceId, l.act])), [s.utteranceLabels]);
  const cat = (id: string) => s.categories.find((c) => c.id === id);

  const px = (e: React.MouseEvent) => e.clientX - svgRef.current!.getBoundingClientRect().left;
  const ticks = Array.from({ length: 11 }, (_, i) => (duration * i) / 10);

  return (
    <div className="card timeline" ref={ref}>
      <div className="card-title">
        Session timeline
        <span className="hint">
          {armed ? `Click to place a “${cat(armed)?.name}” label` : 'Drag to select a window · click to move the playhead'}
        </span>
      </div>
      <svg
        ref={svgRef}
        width={width}
        height={height}
        className={armed ? 'armed-cursor' : ''}
        onMouseDown={(e) => setDrag({ x0: px(e), x1: px(e) })}
        onMouseMove={(e) => drag && setDrag({ ...drag, x1: px(e) })}
        onMouseLeave={() => setDrag(null)}
        onMouseUp={(e) => {
          if (!drag) return;
          const x1 = px(e);
          if (Math.abs(x1 - drag.x0) < 4) {
            const t = +tOf(x1).toFixed(1);
            if (armed) onAssign(t);
            else setPlayhead(t);
          } else {
            onSelect({ start: +tOf(Math.min(drag.x0, x1)).toFixed(1), end: +tOf(Math.max(drag.x0, x1)).toFixed(1), source: 'brush' });
          }
          setDrag(null);
        }}
      >
        {s.episodes.map((e) => (
          <rect key={e.id} x={x(e.start)} y={30} width={Math.max(1, x(e.end) - x(e.start))} height={participants.length * TRACK + 4} fill="#6366f1" opacity={0.06}>
            <title>{e.name}</title>
          </rect>
        ))}
        {participants.map((p, i) => {
          const y = 34 + i * TRACK;
          return (
            <g key={p}>
              <text x={4} y={y + 14} fontSize={12} fill={color(p)} fontWeight={600}>
                {p}
              </text>
              <line x1={LEFT} x2={LEFT + plotW} y1={y + TRACK / 2} y2={y + TRACK / 2} stroke="#e2e8f0" />
              {(speech[p] ?? []).map((seg, j) => (
                <rect key={j} x={x(seg.start)} y={y + 4} width={Math.max(1, x(seg.end) - x(seg.start))} height={TRACK - 8} fill={color(p)} opacity={0.35} />
              ))}
              {s.utterances
                .filter((u) => u.participant === p)
                .map((u) => (
                  <circle key={u.id} cx={x(u.start)} cy={y + TRACK / 2} r={3.5} fill={ACT_COLORS[act.get(u.id) ?? 'other']} stroke="#fff">
                    <title>{`${fmtTime(u.start)} ${u.text} [${act.get(u.id) ?? 'unlabelled'}]`}</title>
                  </circle>
                ))}
            </g>
          );
        })}
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={height - 6} fontSize={10} fill="#64748b" textAnchor="middle">
            {fmtTime(t)}
          </text>
        ))}
        {selection && (
          <rect x={x(Math.min(selection.start, selection.end))} y={28} width={Math.abs(x(selection.end) - x(selection.start))} height={participants.length * TRACK + 8} fill="#0ea5e9" opacity={0.15} stroke="#0284c7" />
        )}
        {drag && <rect x={Math.min(drag.x0, drag.x1)} y={28} width={Math.abs(drag.x1 - drag.x0)} height={participants.length * TRACK + 8} fill="#0ea5e9" opacity={0.2} />}
        {s.labels.map((l) => (
          <g
            key={l.id}
            className="label-marker"
            onMouseDown={(e) => e.stopPropagation()}
            onMouseUp={(e) => {
              e.stopPropagation();
              onSelectLabel(l);
            }}
          >
            <line x1={x(l.time)} x2={x(l.time)} y1={labelsY} y2={34 + participants.length * TRACK} stroke={cat(l.category)?.color ?? '#999'} strokeDasharray="3 2" />
            <path d={`M${x(l.time) - 6},${labelsY - 12} h12 l-6,10 z`} fill={cat(l.category)?.color ?? '#999'} />
            <title>{`${fmtTime(l.time)} ${cat(l.category)?.name ?? l.category}${l.note ? ' — ' + l.note : ''} (click to select)`}</title>
          </g>
        ))}
        <line x1={x(playhead)} x2={x(playhead)} y1={8} y2={height - 18} stroke="#0f172a" strokeWidth={1.5} pointerEvents="none" />
      </svg>
      <div className="legend">
        {Object.entries(ACT_COLORS).map(([a, c]) => (
          <span key={a}>
            <i style={{ background: c }} /> {a}
          </span>
        ))}
        <span className="hint">bars = speaking (r5) · dots = utterances (r13/r14) · ▼ = labels (r2)</span>
      </div>
    </div>
  );
}
