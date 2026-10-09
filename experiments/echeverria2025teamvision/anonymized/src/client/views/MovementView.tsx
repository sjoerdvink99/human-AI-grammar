// r8 — (r7: movement table) translated to a speed-over-time line chart.
import { useWidth, fmtTime } from '../util.ts';
import { Legend, type ViewProps } from './ViewsGrid.tsx';

export function MovementView({ d, participants, color, picked, onPick, domain }: ViewProps & { domain: { start: number; end: number } }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const H = 200;
  const L = 36;
  const max = Math.max(0.5, ...d.movement.map((m) => m.speed));
  const x = (t: number) => L + ((t - domain.start) / Math.max(1e-6, domain.end - domain.start)) * (w - L - 8);
  const y = (v: number) => H - 20 - (v / max) * (H - 30);
  const dim = picked.length > 0;
  return (
    <div className="card" ref={ref}>
      <div className="card-title">Movement (r8) <span className="hint">speed, m/s</span></div>
      {d.movement.length === 0 ? (
        <div className="placeholder">No position data in scope.</div>
      ) : (
        <svg width={w} height={H}>
          {[0, max / 2, max].map((v) => (
            <g key={v}>
              <line x1={L} x2={w - 8} y1={y(v)} y2={y(v)} stroke="#f1f5f9" />
              <text x={L - 4} y={y(v) + 3} fontSize={10} textAnchor="end" fill="#64748b">{v.toFixed(1)}</text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((k) => {
            const t = domain.start + k * (domain.end - domain.start);
            return <text key={k} x={x(t)} y={H - 4} fontSize={10} textAnchor="middle" fill="#64748b">{fmtTime(t)}</text>;
          })}
          {participants.map((p) => {
            const pts = d.movement.filter((m) => m.participant === p);
            if (!pts.length) return null;
            const on = picked.includes(p);
            return (
              <polyline
                key={p}
                className="pickable"
                points={pts.map((m) => `${x(m.t + 1)},${y(m.speed)}`).join(' ')}
                fill="none"
                stroke={color(p)}
                strokeWidth={on ? 3 : 1.5}
                opacity={dim && !on ? 0.3 : 1}
                onClick={() => onPick(p)}
              >
                <title>{p}</title>
              </polyline>
            );
          })}
        </svg>
      )}
      <Legend participants={participants} color={color} picked={picked} onPick={onPick} />
    </div>
  );
}
