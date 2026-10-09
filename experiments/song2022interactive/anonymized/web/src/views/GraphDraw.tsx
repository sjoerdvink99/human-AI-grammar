// Node-link drawing used by every graph view. Positions are in a unit square, scaled to width/height.
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, type SimulationNodeDatum } from 'd3';
import type { ReactNode } from 'react';

export interface Drawable {
  nodes: { id: string; label: string }[];
  edges: [string, string][];
}
export type Positions = Record<string, { x: number; y: number }>;

export const LABEL_COLORS: Record<string, string> = {
  C: '#7a7f87',
  N: '#3b6fd8',
  O: '#d8453b',
  S: '#d4a514',
  Cl: '#2e9e5b',
};
export const MATCH_COLORS = ['#e6550d', '#3182bd', '#31a354', '#756bb1', '#e7298a', '#17becf', '#bcbd22', '#8c564b', '#636363', '#d62728'];

const cache = new Map<string, Positions>();

/** Deterministic force layout normalised to [0.08, 0.92]². */
export function layout(g: Drawable): Positions {
  const key = JSON.stringify([g.nodes.map((n) => n.id), g.edges]);
  if (cache.has(key)) return cache.get(key)!;
  type N = SimulationNodeDatum & { id: string };
  const nodes: N[] = g.nodes.map((n) => ({ id: n.id }));
  const links = g.edges.map(([s, t]) => ({ source: s, target: t }));
  const sim = forceSimulation(nodes)
    .force('link', forceLink<N, { source: string; target: string }>(links).id((d) => d.id).distance(30).strength(1))
    .force('charge', forceManyBody().strength(-90))
    .force('collide', forceCollide(12))
    .force('center', forceCenter(0, 0))
    .stop();
  for (let i = 0; i < 300; i++) sim.tick();
  const xs = nodes.map((n) => n.x ?? 0);
  const ys = nodes.map((n) => n.y ?? 0);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(maxX - minX, maxY - minY, 40);
  const pos: Positions = {};
  for (const n of nodes) {
    pos[n.id] = {
      x: 0.08 + 0.84 * (((n.x ?? 0) - minX) / span + (1 - (maxX - minX) / span) / 2),
      y: 0.08 + 0.84 * (((n.y ?? 0) - minY) / span + (1 - (maxY - minY) / span) / 2),
    };
  }
  cache.set(key, pos);
  return pos;
}

export function GraphDraw({
  graph,
  width,
  height,
  highlight,
  dimUnhighlighted = false,
  showIds = false,
  children,
}: {
  graph: Drawable;
  width: number;
  height: number;
  /** nodeId → ring colour */
  highlight?: Map<string, string>;
  dimUnhighlighted?: boolean;
  showIds?: boolean;
  children?: ReactNode;
}) {
  const pos = layout(graph);
  const r = Math.max(5, Math.min(11, width / 22));
  const P = (id: string) => ({ x: (pos[id]?.x ?? 0.5) * width, y: (pos[id]?.y ?? 0.5) * height });
  const hl = (id: string) => highlight?.get(id);
  return (
    <svg width={width} height={height} className="graph-draw">
      {graph.edges.map(([a, b], i) => {
        const pa = P(a);
        const pb = P(b);
        const on = hl(a) && hl(b);
        return (
          <line
            key={i}
            x1={pa.x}
            y1={pa.y}
            x2={pb.x}
            y2={pb.y}
            stroke={on ? '#222' : '#b8bcc4'}
            strokeWidth={on ? 2.5 : 1.5}
            opacity={dimUnhighlighted && !on ? 0.35 : 1}
          />
        );
      })}
      {graph.nodes.map((n) => {
        const p = P(n.id);
        const ring = hl(n.id);
        return (
          <g key={n.id} transform={`translate(${p.x},${p.y})`} opacity={dimUnhighlighted && !ring ? 0.35 : 1}>
            {ring && <circle r={r + 3.5} fill="none" stroke={ring} strokeWidth={3} />}
            <circle r={r} fill={LABEL_COLORS[n.label] ?? '#999'} stroke="#fff" strokeWidth={1} />
            {r >= 8 && (
              <text textAnchor="middle" dy="0.35em" fontSize={r * 0.9} fill="#fff" fontWeight={600} pointerEvents="none">
                {n.label}
              </text>
            )}
            {showIds && (
              <text x={r + 3} y={-r} fontSize={9} fill="#555" pointerEvents="none">
                {n.id}
              </text>
            )}
          </g>
        );
      })}
      {children}
    </svg>
  );
}
