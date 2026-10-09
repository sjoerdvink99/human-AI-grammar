import { useEffect, useMemo, useRef, useState } from 'react';
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, type SimulationNodeDatum } from 'd3-force';
import type { KnowledgeGraph } from '../types.ts';

interface SimNode extends SimulationNodeDatum {
  id: string;
}

export interface GraphHighlight {
  primary?: string[]; // node ids, strong highlight
  secondary?: string[]; // node ids, soft highlight
  edges?: string[]; // edge ids
}

interface Props {
  kg: KnowledgeGraph;
  highlight?: GraphHighlight;
  onNodeClick?: (id: string) => void;
  onEdgeClick?: (id: string) => void;
  emptyText?: string;
}

const W = 800;
const H = 600;

/** Node-link view of knowledge_graph. Clicking is the [human select] affordance of processes 3 and 4. */
export function GraphView({ kg, highlight, onNodeClick, onEdgeClick, emptyText }: Props) {
  const positions = useRef(new Map<string, { x: number; y: number }>());
  const [, setTick] = useState(0);
  const [drag, setDrag] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const simRef = useRef<ReturnType<typeof forceSimulation<SimNode>> | null>(null);

  const structureKey = useMemo(
    () => kg.nodes.map((n) => n.id).join(',') + '|' + kg.edges.map((e) => `${e.source}>${e.target}`).join(','),
    [kg],
  );

  useEffect(() => {
    const nodes: SimNode[] = kg.nodes.map((n) => {
      const p = positions.current.get(n.id);
      return { id: n.id, x: p?.x ?? W / 2 + (Math.random() - 0.5) * 200, y: p?.y ?? H / 2 + (Math.random() - 0.5) * 200 };
    });
    const links = kg.edges.map((e) => ({ source: e.source, target: e.target }));
    const sim = forceSimulation(nodes)
      .force('charge', forceManyBody().strength(-380))
      .force('link', forceLink<SimNode, { source: string; target: string }>(links).id((d) => d.id).distance(130))
      .force('center', forceCenter(W / 2, H / 2))
      .force('collide', forceCollide(48))
      .alpha(positions.current.size ? 0.4 : 1)
      .on('tick', () => {
        for (const n of nodes) {
          n.x = Math.max(60, Math.min(W - 60, n.x ?? 0));
          n.y = Math.max(30, Math.min(H - 30, n.y ?? 0));
          positions.current.set(n.id, { x: n.x, y: n.y });
        }
        setTick((t) => t + 1);
      });
    simRef.current = sim;
    return () => {
      sim.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureKey]);

  const toSvg = (ev: React.PointerEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };

  if (kg.nodes.length === 0) return <div className="graph-empty">{emptyText ?? 'The knowledge graph is empty.'}</div>;

  const prim = new Set(highlight?.primary ?? []);
  const sec = new Set(highlight?.secondary ?? []);
  const hiEdges = new Set(highlight?.edges ?? []);
  const pos = (id: string) => positions.current.get(id) ?? { x: W / 2, y: H / 2 };

  return (
    <svg
      ref={svgRef}
      className="graph"
      viewBox={`0 0 ${W} ${H}`}
      onPointerMove={(ev) => {
        if (!drag) return;
        const sim = simRef.current;
        const n = sim?.nodes().find((x) => x.id === drag);
        if (n) {
          const p = toSvg(ev);
          n.fx = p.x;
          n.fy = p.y;
          sim!.alpha(0.2).restart();
        }
      }}
      onPointerUp={() => {
        const n = simRef.current?.nodes().find((x) => x.id === drag);
        if (n) {
          n.fx = null;
          n.fy = null;
        }
        setDrag(null);
      }}
    >
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#8a94a6" />
        </marker>
        <marker id="arrow-hi" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L10,5 L0,10 z" fill="#d9480f" />
        </marker>
      </defs>
      {kg.edges.map((e) => {
        const a = pos(e.source);
        const b = pos(e.target);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const r = 34;
        const x2 = b.x - (dx / len) * r;
        const y2 = b.y - (dy / len) * r;
        const hi = hiEdges.has(e.id);
        return (
          <g key={e.id} className={`edge ${hi ? 'hi' : ''}`} onClick={() => onEdgeClick?.(e.id)}>
            <line x1={a.x} y1={a.y} x2={x2} y2={y2} className="edge-hit" />
            <line x1={a.x} y1={a.y} x2={x2} y2={y2} className="edge-line" markerEnd={hi ? 'url(#arrow-hi)' : 'url(#arrow)'} />
            <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 4} className="edge-label">
              {e.relationClass}
            </text>
          </g>
        );
      })}
      {kg.nodes.map((n) => {
        const p = pos(n.id);
        const cls = prim.has(n.id) ? 'primary' : sec.has(n.id) ? 'secondary' : '';
        const label = n.name.length > 22 ? n.name.slice(0, 21) + '…' : n.name;
        return (
          <g
            key={n.id}
            className={`node ${cls}`}
            transform={`translate(${p.x},${p.y})`}
            onPointerDown={(ev) => {
              (ev.target as Element).setPointerCapture?.(ev.pointerId);
              setDrag(n.id);
            }}
            onClick={() => onNodeClick?.(n.id)}
          >
            <title>{n.description}</title>
            <rect x={-Math.max(34, label.length * 3.6 + 10)} y={-15} width={Math.max(68, label.length * 7.2 + 20)} height={30} rx={15} />
            <text textAnchor="middle" dy="0.35em">
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
