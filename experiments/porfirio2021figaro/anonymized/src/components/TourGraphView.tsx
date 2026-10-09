import type { TourGraph } from '../../shared/types';
import { CATEGORY_COLOR } from './PlanView';

/** Node-link view of r13, drawn in plan coordinates (to be placed inside a PlanView overlay). */
export default function TourGraphView({ graph, active }: { graph: TourGraph; active?: string }) {
  const node = (id: string) => graph.nodes.find((n) => n.id === id)!;
  return (
    <g>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="22" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#333" />
        </marker>
      </defs>
      {graph.edges.map((e, i) => {
        const a = node(e.from), b = node(e.to);
        if (e.kind === 'same-room') {
          const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - 40;
          return <path key={i} d={`M${a.x},${a.y} Q${mx},${my} ${b.x},${b.y}`} fill="none" stroke="#999" strokeDasharray="5 5" strokeWidth={1.5} />;
        }
        return <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#333" strokeWidth={2.5} markerEnd="url(#arrow)" />;
      })}
      {graph.nodes.map((n) => (
        <g key={n.id}>
          <circle cx={n.x} cy={n.y} r={active === n.id ? 20 : 16} fill={CATEGORY_COLOR[n.category]} stroke={active === n.id ? '#000' : '#fff'} strokeWidth={3} />
          <text x={n.x} y={n.y + 5} textAnchor="middle" fontSize={14} fontWeight={700} fill="#fff">{n.order + 1}</text>
        </g>
      ))}
    </g>
  );
}
