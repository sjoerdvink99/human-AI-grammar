import type { Analytics, Session } from '../../../server/types.ts';
import { fmt } from '../api.ts';

/** tool_2 [translate]: speaking_interactions_1 → sociogram_1 */
export function Sociogram({ a, session }: { a: Analytics; session: Session }) {
  const W = 420, H = 330, cx = W / 2, cy = H / 2, R = 115;
  const n = session.students.length;
  const pos = Object.fromEntries(
    session.students.map((s, i) => {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      return [s.id, { x: cx + R * Math.cos(ang), y: cy + R * Math.sin(ang) }];
    }),
  );
  const maxSpeak = Math.max(1, ...Object.values(a.speakingSeconds));
  const maxEdge = Math.max(1, ...a.speakingInteractions.map((e) => e.seconds));
  const radius = (id: string) => 14 + 20 * Math.sqrt((a.speakingSeconds[id] ?? 0) / maxSpeak);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="viz">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#495057" />
        </marker>
      </defs>
      {a.speakingInteractions.map((e) => {
        const p = pos[e.from], q = pos[e.to];
        if (!p || !q) return null;
        const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy);
        const nx = -dy / len, ny = dx / len; // curve to separate A→B and B→A
        const mx = (p.x + q.x) / 2 + nx * 22, my = (p.y + q.y) / 2 + ny * 22;
        const r2 = radius(e.to) + 3;
        const ex = q.x - ((q.x - mx) / Math.hypot(q.x - mx, q.y - my)) * r2;
        const ey = q.y - ((q.y - my) / Math.hypot(q.x - mx, q.y - my)) * r2;
        const w = 1 + 7 * (e.seconds / maxEdge);
        return (
          <g key={e.from + e.to}>
            <path d={`M${p.x},${p.y} Q${mx},${my} ${ex},${ey}`} fill="none" stroke="#495057" strokeOpacity={0.55} strokeWidth={w} markerEnd="url(#arrow)">
              <title>{e.from} → {e.to}: {fmt(e.seconds)}</title>
            </path>
            <text x={mx} y={my} className="edge-label">{Math.round(e.seconds)}s</text>
          </g>
        );
      })}
      {session.students.map((s) => (
        <g key={s.id}>
          <circle cx={pos[s.id].x} cy={pos[s.id].y} r={radius(s.id)} fill={s.color}>
            <title>{s.name} spoke {fmt(a.speakingSeconds[s.id] ?? 0)}</title>
          </circle>
          <text x={pos[s.id].x} y={pos[s.id].y + 4} textAnchor="middle" className="node-label">{s.name}</text>
          <text x={pos[s.id].x} y={pos[s.id].y + radius(s.id) + 13} textAnchor="middle" className="axis-label">{s.role} · {fmt(a.speakingSeconds[s.id] ?? 0)}</text>
        </g>
      ))}
      {a.speakingInteractions.length === 0 && <text x={cx} y={cy} textAnchor="middle" className="axis-label muted">No face-to-face speech in this interval</text>}
    </svg>
  );
}
