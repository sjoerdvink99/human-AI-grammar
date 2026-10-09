/**
 * The route canvas: any (…: artifact graph) rendered as a node-link view.
 *
 * Doubles as the affordance for process 5 step 1 — [human select] →
 * (problematic_molecules_1: selection formal)* — selection happens on the
 * medium itself, by clicking nodes.
 */
import type { RouteGraph } from '../types';
import { NODE_SIZE, layoutRoute, routeDepth, stepProducing } from '../state/route';

interface Props {
  route: RouteGraph | null;
  selected?: string[];
  onToggle?: (nodeId: string) => void;
  selectable?: boolean;
  compact?: boolean;
  caption?: string;
}

export function RouteView({
  route,
  selected = [],
  onToggle,
  selectable = false,
  compact = false,
  caption,
}: Props) {
  if (!route) {
    return <div className="empty">No route yet.</div>;
  }
  const layout = layoutRoute(route);
  const { w, h } = NODE_SIZE;
  const scale = compact ? 0.62 : 1;

  return (
    <figure className="route-view">
      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        width={layout.width * scale}
        height={layout.height * scale}
        role="img"
        aria-label={caption ?? 'route graph'}
      >
        <defs>
          <marker
            id="arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--edge)" />
          </marker>
        </defs>

        {layout.edges.map((e, i) => {
          const x1 = e.from.x + w / 2;
          const y1 = e.from.y;
          const x2 = e.to.x + w / 2;
          const y2 = e.to.y + h;
          const my = (y1 + y2) / 2;
          return (
            <g key={`${e.step.id}-${i}`}>
              <path
                d={`M ${x1} ${y1} C ${x1} ${my}, ${x2} ${my}, ${x2} ${y2}`}
                className="edge"
                markerEnd="url(#arrow)"
              />
              {!compact && e.from === layout.edges.find((x) => x.step === e.step)?.from && (
                <text className="edge-label" x={(x1 + x2) / 2} y={my - 4} textAnchor="middle">
                  {e.step.label}
                </text>
              )}
            </g>
          );
        })}

        {layout.nodes.map((n) => {
          const isSel = selected.includes(n.id);
          const isLeaf = !stepProducing(route, n.id);
          return (
            <g
              key={n.id}
              transform={`translate(${n.x} ${n.y})`}
              className={[
                'node',
                n.role === 'target' ? 'target' : '',
                isSel ? 'selected' : '',
                selectable ? 'selectable' : '',
                isLeaf ? 'leaf' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={selectable && onToggle ? () => onToggle(n.id) : undefined}
              tabIndex={selectable ? 0 : -1}
              role={selectable ? 'checkbox' : undefined}
              aria-checked={selectable ? isSel : undefined}
              onKeyDown={
                selectable && onToggle
                  ? (ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        onToggle(n.id);
                      }
                    }
                  : undefined
              }
            >
              <rect width={w} height={h} rx="8" />
              <text className="structure" x={w / 2} y={24} textAnchor="middle">
                {truncate(n.structure, 18)}
              </text>
              <text className="meta" x={w / 2} y={43} textAnchor="middle">
                {n.role === 'target' ? 'target' : isLeaf ? 'leaf' : 'intermediate'}
                {n.availability ? ` · ${n.availability === 'in_stock' ? 'in stock' : 'not in stock'}` : ''}
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption>
        {caption ?? route.id} · {route.nodes.length} nodes · {route.steps.length} steps · depth{' '}
        {routeDepth(route)}
        {route.rationale ? ` · ${route.rationale}` : ''}
      </figcaption>
    </figure>
  );
}

function truncate(s: string, n: number) {
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
}
