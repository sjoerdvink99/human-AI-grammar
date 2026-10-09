import type { Analytics, Session } from '../../../server/types.ts';
import { fmt } from '../api.ts';

/** tool_2 [translate]: priority_behaviours_1 → priority_chart_1 */
export function PriorityChart({ a, session }: { a: Analytics; session: Session }) {
  const W = 520;
  const L = 150;
  const barH = 34;
  const total = Math.max(1, a.intervalSeconds);
  const zoneLabel = (task: 'primary' | 'secondary') =>
    session.layout.zones.find((z) => z.task === task)?.label.replace(/\s*\((primary|secondary)\)/, '') ?? task;
  const tasks = (['primary', 'secondary'] as const).map((task) => {
    const ind = a.priorityBehaviours.find((r) => r.task === task && r.mode === 'individual')?.seconds ?? 0;
    const tog = a.priorityBehaviours.find((r) => r.task === task && r.mode === 'together')?.seconds ?? 0;
    return { task, ind, tog };
  });
  const scale = (W - L - 70) / total;
  const color = { primary: ['#ffa94d', '#d9480f'], secondary: ['#74c0fc', '#1864ab'] };
  return (
    <svg viewBox={`0 0 ${W} 170`} className="viz">
      {tasks.map((t, i) => {
        const y = 20 + i * 60;
        return (
          <g key={t.task}>
            <text x={0} y={y + 14} className="axis-label strong">{t.task === 'primary' ? 'Primary task' : 'Secondary task'}</text>
            <text x={0} y={y + 30} className="axis-label">{zoneLabel(t.task)}</text>
            <rect x={L} y={y} width={W - L - 70} height={barH} fill="#f1f3f5" />
            <rect x={L} y={y} width={t.ind * scale} height={barH} fill={color[t.task][0]}>
              <title>Individually: {fmt(t.ind)}</title>
            </rect>
            <rect x={L + t.ind * scale} y={y} width={t.tog * scale} height={barH} fill={color[t.task][1]}>
              <title>Together: {fmt(t.tog)}</title>
            </rect>
            <text x={L + (t.ind + t.tog) * scale + 6} y={y + 22} className="axis-label">
              {Math.round(((t.ind + t.tog) / total) * 100)}%
            </text>
            {t.ind * scale > 50 && <text x={L + 5} y={y + 22} className="bar-label">{fmt(t.ind)}</text>}
            {t.tog * scale > 50 && <text x={L + t.ind * scale + 5} y={y + 22} className="bar-label light">{fmt(t.tog)}</text>}
          </g>
        );
      })}
      <g transform="translate(0,150)">
        <rect width={12} height={12} fill="#adb5bd" />
        <text x={16} y={10} className="axis-label">individually (1 student)</text>
        <rect x={180} width={12} height={12} fill="#495057" />
        <text x={196} y={10} className="axis-label">together (2+ students)</text>
      </g>
      <text x={W - 4} y={160} textAnchor="end" className="axis-label muted">% of {fmt(total)}</text>
    </svg>
  );
}
