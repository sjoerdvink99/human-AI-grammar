import { useMemo, useRef, useState } from 'react';
import type { Graph } from '../../shared/types';
import { layoutGraph, type Positions } from '../layout';
import { elementColor } from '../colors';

interface Props {
  graph: Graph;
  size?: number;
  /** nodeId -> highlight colour (ring) */
  highlight?: Record<string, string>;
  /** nodes drawn faded (e.g. not part of the match) */
  fadeUnhighlighted?: boolean;
  /** override positions (e.g. reuse the source graph layout for the query) */
  positions?: Positions;
  /** enable brushing: called with node ids inside the brushed rectangle */
  onBrush?: (nodeIds: string[], additive: boolean) => void;
  onNodeClick?: (nodeId: string) => void;
  selected?: Set<string>;
  showIds?: boolean;
  dashedNodes?: Set<string>;
}

export function GraphView({ graph, size = 160, highlight, fadeUnhighlighted, positions, onBrush, onNodeClick, selected, showIds, dashedNodes }: Props) {
  const pos = useMemo(() => positions ?? layoutGraph(graph), [graph, positions]);
  const pad = size * 0.1;
  const r = Math.max(4, size / 28);
  const X = (id: string) => pad + (pos[id]?.x ?? 0.5) * (size - 2 * pad);
  const Y = (id: string) => pad + (pos[id]?.y ?? 0.5) * (size - 2 * pad);
  const svgRef = useRef<SVGSVGElement>(null);
  const [brush, setBrush] = useState<{ x0: number; y0: number; x1: number; y1: number; add: boolean } | null>(null);

  const local = (e: React.MouseEvent) => {
    const b = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - b.left) / b.width) * size, y: ((e.clientY - b.top) / b.height) * size };
  };

  const finishBrush = () => {
    if (!brush || !onBrush) return setBrush(null);
    const [xa, xb] = [Math.min(brush.x0, brush.x1), Math.max(brush.x0, brush.x1)];
    const [ya, yb] = [Math.min(brush.y0, brush.y1), Math.max(brush.y0, brush.y1)];
    if (xb - xa > 3 || yb - ya > 3) {
      const ids = graph.nodes.filter((n) => X(n.id) >= xa && X(n.id) <= xb && Y(n.id) >= ya && Y(n.id) <= yb).map((n) => n.id);
      onBrush(ids, brush.add);
    }
    setBrush(null);
  };

  return (
    <svg
      ref={svgRef}
      viewBox={`0 0 ${size} ${size}`}
      width={size}
      height={size}
      className={onBrush ? 'graph brushable' : 'graph'}
      onMouseDown={onBrush ? (e) => { const p = local(e); setBrush({ x0: p.x, y0: p.y, x1: p.x, y1: p.y, add: e.shiftKey }); } : undefined}
      onMouseMove={brush ? (e) => { const p = local(e); setBrush({ ...brush, x1: p.x, y1: p.y }); } : undefined}
      onMouseUp={brush ? finishBrush : undefined}
      onMouseLeave={brush ? finishBrush : undefined}
    >
      {graph.edges.map((e, i) => {
        const both = highlight && highlight[e.source] && highlight[e.target];
        const fade = fadeUnhighlighted && !both;
        return (
          <line key={i} x1={X(e.source)} y1={Y(e.source)} x2={X(e.target)} y2={Y(e.target)}
            stroke={both ? '#333' : '#bbb'} strokeWidth={both ? 2.2 : 1.3} opacity={fade ? 0.35 : 1} />
        );
      })}
      {graph.nodes.map((n) => {
        const h = highlight?.[n.id];
        const sel = selected?.has(n.id);
        const fade = fadeUnhighlighted && !h;
        return (
          <g key={n.id} opacity={fade ? 0.35 : 1} onMouseDown={onNodeClick ? (e) => e.stopPropagation() : undefined}
            onClick={onNodeClick ? () => onNodeClick(n.id) : undefined} style={{ cursor: onNodeClick ? 'pointer' : undefined }}>
            {(h || sel) && <circle cx={X(n.id)} cy={Y(n.id)} r={r + 3.5} fill="none" stroke={h ?? '#111'} strokeWidth={3} />}
            <circle cx={X(n.id)} cy={Y(n.id)} r={r} fill={elementColor(n.label)} stroke="#fff" strokeWidth={1}
              strokeDasharray={dashedNodes?.has(n.id) ? '2 2' : undefined} />
            {(showIds || size >= 220) && (
              <text x={X(n.id)} y={Y(n.id) + r * 0.4} fontSize={r * 1.05} textAnchor="middle" fill="#fff" pointerEvents="none">
                {showIds ? n.id : n.label}
              </text>
            )}
            <title>{`node ${n.id} (${n.label})`}</title>
          </g>
        );
      })}
      {brush && (
        <rect x={Math.min(brush.x0, brush.x1)} y={Math.min(brush.y0, brush.y1)} width={Math.abs(brush.x1 - brush.x0)}
          height={Math.abs(brush.y1 - brush.y0)} fill="rgba(80,110,240,0.12)" stroke="#506ef0" strokeDasharray="4 3" />
      )}
    </svg>
  );
}
