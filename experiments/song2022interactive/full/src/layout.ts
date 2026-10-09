import { forceCenter, forceLink, forceManyBody, forceSimulation } from 'd3-force';
import type { Graph } from '../shared/types';

export type Positions = Record<string, { x: number; y: number }>;
const cache = new Map<string, Positions>();

/** Deterministic force layout, normalised to [0,1]². Cached per graph. */
export function layoutGraph(g: Graph): Positions {
  const key = `${g.id}:${g.nodes.length}:${g.edges.length}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const nodes = g.nodes.map((n) => ({ id: n.id } as { id: string; x?: number; y?: number }));
  const links = g.edges.map((e) => ({ source: e.source, target: e.target }));
  const sim = forceSimulation(nodes)
    .force('link', forceLink(links).id((d: any) => d.id).distance(30).strength(1))
    .force('charge', forceManyBody().strength(-60))
    .force('center', forceCenter(0, 0))
    .stop();
  for (let i = 0; i < 300; i++) sim.tick();
  const xs = nodes.map((n) => n.x!);
  const ys = nodes.map((n) => n.y!);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const span = Math.max(x1 - x0, y1 - y0, 1);
  const pos: Positions = {};
  for (const n of nodes) pos[n.id] = { x: 0.5 + (n.x! - (x0 + x1) / 2) / span, y: 0.5 + (n.y! - (y0 + y1) / 2) / span };
  cache.set(key, pos);
  return pos;
}
