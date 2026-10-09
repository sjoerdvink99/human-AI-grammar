import { useEffect, useRef, useState } from 'react';
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, type SimulationNodeDatum } from 'd3-force';
import { RELATION_COLORS, RELATION_INFO } from '../../shared/relations';
import type { KnowledgeGraph } from '../../shared/types';

interface SimNode extends SimulationNodeDatum {
  id: string;
}

interface Props {
  graph: KnowledgeGraph;
  highlightedNodes?: Record<string, 'source' | 'target' | 'related' | 'selected'>;
  selectedEdge?: string | null;
  pendingEdge?: { source: string; target: string } | null;
  onNodeClick?: (id: string) => void;
  onEdgeClick?: (id: string) => void;
  onBackgroundClick?: () => void;
}

const W = 800;
const H = 560;

export function GraphView({ graph, highlightedNodes = {}, selectedEdge, pendingEdge, onNodeClick, onEdgeClick, onBackgroundClick }: Props) {
  const posRef = useRef(new Map<string, { x: number; y: number }>());
  const [, setTick] = useState(0);
  const dragRef = useRef<{ id: string; sim: ReturnType<typeof forceSimulation<SimNode>> } | null>(null);
  const simRef = useRef<ReturnType<typeof forceSimulation<SimNode>> | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const nodes: SimNode[] = graph.nodes.map((n) => {
      const p = posRef.current.get(n.id);
      return { id: n.id, x: p?.x ?? W / 2 + (Math.random() - 0.5) * 200, y: p?.y ?? H / 2 + (Math.random() - 0.5) * 200 };
    });
    const links = graph.edges.map((e) => ({ source: e.source, target: e.target }));
    const sim = forceSimulation<SimNode>(nodes)
      .force('charge', forceManyBody().strength(-350))
      .force('link', forceLink<SimNode, { source: string; target: string }>(links).id((d) => d.id).distance(130))
      .force('center', forceCenter(W / 2, H / 2))
      .force('collide', forceCollide(40))
      .alpha(posRef.current.size ? 0.4 : 1)
      .on('tick', () => {
        for (const n of nodes) {
          n.x = Math.max(40, Math.min(W - 40, n.x ?? 0));
          n.y = Math.max(30, Math.min(H - 30, n.y ?? 0));
          posRef.current.set(n.id, { x: n.x, y: n.y });
        }
        setTick((t) => t + 1);
      });
    simRef.current = sim;
    return () => {
      sim.stop();
    };
  }, [graph]);

  const toSvg = (e: React.PointerEvent) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };

  const pos = (id: string) => posRef.current.get(id) ?? { x: W / 2, y: H / 2 };

  return (
    <svg
      ref={svgRef}
      className="graph"
      viewBox={`0 0 ${W} ${H}`}
      onClick={() => onBackgroundClick?.()}
      onPointerMove={(e) => {
        const d = dragRef.current;
        if (!d) return;
        const p = toSvg(e);
        const n = d.sim.nodes().find((x) => x.id === d.id);
        if (n) {
          n.fx = p.x;
          n.fy = p.y;
          d.sim.alphaTarget(0.2).restart();
        }
      }}
      onPointerUp={() => {
        const d = dragRef.current;
        if (d) {
          const n = d.sim.nodes().find((x) => x.id === d.id);
          if (n) {
            n.fx = null;
            n.fy = null;
          }
          d.sim.alphaTarget(0);
        }
        dragRef.current = null;
      }}
    >
      <defs>
        {Object.entries(RELATION_COLORS).map(([k, c]) => (
          <marker key={k} id={`arrow-${k}`} viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto">
            <path d="M0,0 L10,5 L0,10 z" fill={c} />
          </marker>
        ))}
        <marker id="arrow-pending" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0 L10,5 L0,10 z" fill="#868e96" />
        </marker>
      </defs>
      {graph.nodes.length === 0 && (
        <text x={W / 2} y={H / 2} textAnchor="middle" className="empty">
          The knowledge graph is empty.
        </text>
      )}
      {graph.edges.map((e) => {
        const a = pos(e.source);
        const b = pos(e.target);
        const [x1, y1, x2, y2] = shorten(a, b, 28);
        const sel = selectedEdge === e.id;
        return (
          <g
            key={e.id}
            className={`edge ${sel ? 'edge-selected' : ''}`}
            onClick={(ev) => {
              ev.stopPropagation();
              onEdgeClick?.(e.id);
            }}
          >
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={RELATION_COLORS[e.relation]} strokeWidth={sel ? 4 : 2} markerEnd={`url(#arrow-${e.relation})`} />
            <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 4} textAnchor="middle" className="edge-label" fill={RELATION_COLORS[e.relation]}>
              {RELATION_INFO[e.relation].label}
            </text>
          </g>
        );
      })}
      {pendingEdge && (() => {
        const [x1, y1, x2, y2] = shorten(pos(pendingEdge.source), pos(pendingEdge.target), 28);
        return <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#868e96" strokeWidth={2} strokeDasharray="6 4" markerEnd="url(#arrow-pending)" />;
      })()}
      {graph.nodes.map((n) => {
        const p = pos(n.id);
        const h = highlightedNodes[n.id];
        return (
          <g
            key={n.id}
            className={`node ${h ? `node-${h}` : ''}`}
            transform={`translate(${p.x},${p.y})`}
            onClick={(ev) => {
              ev.stopPropagation();
              onNodeClick?.(n.id);
            }}
            onPointerDown={(ev) => {
              ev.stopPropagation();
              if (simRef.current) dragRef.current = { id: n.id, sim: simRef.current };
            }}
          >
            <circle r={24} />
            <text y={40} textAnchor="middle">
              {n.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function shorten(a: { x: number; y: number }, b: { x: number; y: number }, r: number): [number, number, number, number] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  return [a.x + (dx / d) * r, a.y + (dy / d) * r, b.x - (dx / d) * r, b.y - (dy / d) * r];
}
