// r12 — (r11: proximity edges) translated to a node-link view.
import { useWidth } from '../util.ts';
import { PROXIMITY_M } from '../../shared/tool2.ts';
import type { ViewProps } from './ViewsGrid.tsx';

export function NetworkView({ d, participants, color, picked, onPick }: ViewProps) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const H = 230;
  const cx = w / 2;
  const cy = H / 2;
  const R = Math.min(cx, cy) - 34;
  const pos = new Map(participants.map((p, i) => {
    const a = (i / participants.length) * Math.PI * 2 - Math.PI / 2;
    return [p, { x: cx + R * Math.cos(a), y: cy + R * Math.sin(a) }];
  }));
  const max = Math.max(1, ...d.proximity.map((e) => e.closeSeconds));
  return (
    <div className="card" ref={ref}>
      <div className="card-title">Proximity network (r12) <span className="hint">width = time within {PROXIMITY_M} m · dark = talking while close</span></div>
      {d.proximity.length === 0 ? (
        <div className="placeholder">Needs positions for at least two participants.</div>
      ) : (
        <svg width={w} height={H}>
          {d.proximity.filter((e) => e.closeSeconds > 0).map((e) => {
            const a = pos.get(e.a)!;
            const b = pos.get(e.b)!;
            const talk = e.talkWhileCloseSeconds / Math.max(1e-6, e.closeSeconds);
            return (
              <g key={e.a + e.b}>
                <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={`rgba(15,23,42,${0.15 + 0.75 * talk})`} strokeWidth={1 + (e.closeSeconds / max) * 12} strokeLinecap="round">
                  <title>{`${e.a} – ${e.b}: ${e.closeSeconds}s close, ${e.talkWhileCloseSeconds}s talking while close`}</title>
                </line>
                <text x={a.x + (b.x - a.x) * 0.35} y={a.y + (b.y - a.y) * 0.35 - 4} fontSize={10} fill="#475569" textAnchor="middle">{e.closeSeconds.toFixed(0)}s</text>
              </g>
            );
          })}
          {participants.map((p) => {
            const q = pos.get(p)!;
            const on = picked.includes(p);
            return (
              <g key={p} className="pickable" onClick={() => onPick(p)}>
                <circle cx={q.x} cy={q.y} r={on ? 16 : 13} fill={color(p)} stroke={on ? '#0f172a' : '#fff'} strokeWidth={on ? 3 : 2} />
                <text x={q.x} y={q.y + 28} fontSize={12} textAnchor="middle" fill="#0f172a">{p}</text>
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}
