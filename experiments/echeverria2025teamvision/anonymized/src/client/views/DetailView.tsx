// r19 — detail of the selected window (output of tool_2 select in P8); the surface for P11's human select -> r24.
import { useRef } from 'react';
import type { EventCategory, MomentSelection } from '../../shared/types.ts';
import type { DetailModel } from '../../shared/tool2.ts';
import { ACT_COLORS, fmtTime, useWidth } from '../util.ts';

interface Props {
  detail: DetailModel;
  participants: string[];
  color: (p: string) => string;
  categories: EventCategory[];
  moment: MomentSelection | null;
  onMoment: (m: MomentSelection) => void;
}

export function DetailView({ detail, participants, color, categories, moment, onMoment }: Props) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const svgRef = useRef<SVGSVGElement>(null);
  const { window: win } = detail;
  const L = 60;
  const T = 30;
  const H = 20 + participants.length * T + 20;
  const x = (t: number) => L + ((t - win.start) / Math.max(1e-6, win.end - win.start)) * (w - L - 10);
  const tOf = (px: number) => win.start + ((px - L) / (w - L - 10)) * (win.end - win.start);
  const cat = (id: string) => categories.find((c) => c.id === id);
  const ticks = Array.from({ length: 7 }, (_, i) => win.start + (i / 6) * (win.end - win.start));

  return (
    <div className="card detail" ref={ref}>
      <div className="card-title">
        Selection detail (r19) · {fmtTime(win.start)}–{fmtTime(win.end)}
        <span className="hint">Click a moment or an utterance for a snapshot</span>
      </div>
      <svg
        ref={svgRef}
        width={w}
        height={H}
        onClick={(e) => {
          const px = e.clientX - svgRef.current!.getBoundingClientRect().left;
          if (px >= L) onMoment({ time: +Math.max(win.start, Math.min(win.end, tOf(px))).toFixed(1) });
        }}
      >
        {participants.map((p, i) => {
          const y = 16 + i * T;
          return (
            <g key={p}>
              <text x={4} y={y + 18} fontSize={12} fill={color(p)} fontWeight={600}>{p}</text>
              <rect x={L} y={y + 2} width={w - L - 10} height={T - 4} fill="#f8fafc" />
              {(detail.speech[p] ?? []).map((s, j) => (
                <rect key={j} x={x(s.start)} y={y + T - 8} width={Math.max(1, x(s.end) - x(s.start))} height={4} fill={color(p)} opacity={0.6} />
              ))}
              {detail.utterances.filter((u) => u.participant === p).map((u) => (
                <rect
                  key={u.id}
                  className="pickable"
                  x={x(Math.max(win.start, u.start))}
                  y={y + 4}
                  width={Math.max(2, x(Math.min(win.end, u.end)) - x(Math.max(win.start, u.start)))}
                  height={T - 14}
                  rx={3}
                  fill={ACT_COLORS[u.act]}
                  stroke={moment?.utteranceId === u.id ? '#0f172a' : 'none'}
                  strokeWidth={2}
                  onClick={(e) => {
                    e.stopPropagation();
                    onMoment({ time: +((u.start + u.end) / 2).toFixed(1), utteranceId: u.id });
                  }}
                >
                  <title>{`${u.text} [${u.act}]`}</title>
                </rect>
              ))}
            </g>
          );
        })}
        {detail.labels.map((l) => (
          <g key={l.id} pointerEvents="none">
            <line x1={x(l.time)} x2={x(l.time)} y1={10} y2={H - 18} stroke={cat(l.category)?.color ?? '#999'} strokeDasharray="3 2" />
            <text x={x(l.time) + 3} y={10} fontSize={10} fill={cat(l.category)?.color ?? '#999'}>{cat(l.category)?.name}</text>
          </g>
        ))}
        {moment && <line x1={x(moment.time)} x2={x(moment.time)} y1={12} y2={H - 18} stroke="#0f172a" strokeWidth={2} pointerEvents="none" />}
        {ticks.map((t) => (
          <text key={t} x={x(t)} y={H - 4} fontSize={10} fill="#64748b" textAnchor="middle">{fmtTime(t)}</text>
        ))}
      </svg>
      <ol className="transcript">
        {detail.utterances.map((u) => (
          <li key={u.id} className={moment?.utteranceId === u.id ? 'on' : ''} onClick={() => onMoment({ time: +((u.start + u.end) / 2).toFixed(1), utteranceId: u.id })}>
            <span className="time">{fmtTime(u.start)}</span>
            <b style={{ color: color(u.participant) }}>{u.participant}</b>
            <span className="act" style={{ background: ACT_COLORS[u.act] }}>{u.act}</span>
            {u.text}
          </li>
        ))}
        {!detail.utterances.length && <li className="hint">No utterances in this window.</li>}
      </ol>
    </div>
  );
}
