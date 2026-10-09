import { useRef, useState } from 'react';
import type { Edge, GraphNode } from '../shared/types';
import type { Point } from '../shared/extract';
import { labelColor } from './layout';

interface Props {
  nodes: GraphNode[];
  edges: Edge[];
  positions: Map<number, Point>; // unit box
  size: number;
  highlight?: Record<number, string>; // node id -> ring colour
  dimUnhighlighted?: boolean;
  showLabels?: boolean;
  /** enable lasso drawing; called with the polygon in unit coordinates */
  onLasso?: (poly: Point[]) => void;
  region?: Point[];
}

/** Generic node-link renderer used by every graph view. */
export function GraphView({ nodes, edges, positions, size, highlight = {}, dimUnhighlighted, showLabels, onLasso, region }: Props) {
  const pad = size < 150 ? 10 : 24;
  const toPx = (p: Point) => ({ x: pad + p.x * (size - 2 * pad), y: pad + p.y * (size - 2 * pad) });
  const toUnit = (x: number, y: number): Point => ({ x: (x - pad) / (size - 2 * pad), y: (y - pad) / (size - 2 * pad) });
  const [drawing, setDrawing] = useState<Point[] | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const r = size < 150 ? 5 : Math.max(9, size / 30);
  const hasHL = Object.keys(highlight).length > 0;

  const evtPoint = (e: React.PointerEvent) => {
    const rect = svgRef.current!.getBoundingClientRect();
    return toUnit(((e.clientX - rect.left) / rect.width) * size, ((e.clientY - rect.top) / rect.height) * size);
  };
  const poly = drawing ?? region;

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      className={onLasso ? 'graph lasso' : 'graph'}
      onPointerDown={onLasso ? (e) => { (e.target as Element).setPointerCapture?.(e.pointerId); setDrawing([evtPoint(e)]); } : undefined}
      onPointerMove={onLasso ? (e) => drawing && setDrawing([...drawing, evtPoint(e)]) : undefined}
      onPointerUp={onLasso ? () => { if (drawing && drawing.length > 2) onLasso(drawing); setDrawing(null); } : undefined}
    >
      {poly && poly.length > 1 && (
        <polygon points={poly.map((p) => { const q = toPx(p); return `${q.x},${q.y}`; }).join(' ')} className="lasso-poly" />
      )}
      {edges.map(([a, b], i) => {
        const pa = positions.get(a), pb = positions.get(b);
        if (!pa || !pb) return null;
        const A = toPx(pa), B = toPx(pb);
        const on = highlight[a] && highlight[b];
        return <line key={i} x1={A.x} y1={A.y} x2={B.x} y2={B.y} stroke={on ? '#333' : '#bbb'} strokeWidth={on ? 2 : 1} opacity={dimUnhighlighted && hasHL && !on ? 0.35 : 1} />;
      })}
      {nodes.map((n) => {
        const p = positions.get(n.id);
        if (!p) return null;
        const P = toPx(p);
        const hl = highlight[n.id];
        return (
          <g key={n.id} opacity={dimUnhighlighted && hasHL && !hl ? 0.35 : 1}>
            <title>{`${n.label} #${n.id} · area ${n.area}`}</title>
            {hl && <circle cx={P.x} cy={P.y} r={r + (size < 150 ? 3 : 5)} fill="none" stroke={hl} strokeWidth={size < 150 ? 2.5 : 4} />}
            <circle cx={P.x} cy={P.y} r={r} fill={labelColor(n.label)} stroke="#555" strokeWidth={1} strokeDasharray={n.label === '*' ? '2 2' : undefined} />
            {showLabels && <text x={P.x} y={P.y + r + 12} textAnchor="middle" className="node-label">{n.label}</text>}
          </g>
        );
      })}
    </svg>
  );
}
