import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, type SimulationNodeDatum } from 'd3-force';
import type { Graph } from '../shared/types';
import type { Point } from '../shared/extract';

const cache = new Map<string, Map<number, Point>>();

/** Deterministic force layout in a unit box [0,1]^2, cached per graph id. */
export function graphLayout(g: Graph): Map<number, Point> {
  const hit = cache.get(g.id);
  if (hit) return hit;
  type N = SimulationNodeDatum & { id: number };
  const nodes: N[] = g.nodes.map((n) => ({ id: n.id }));
  const links = g.edges.map(([s, t]) => ({ source: s, target: t }));
  const sim = forceSimulation(nodes)
    .force('link', forceLink(links).id((d) => (d as N).id).distance(40))
    .force('charge', forceManyBody().strength(-120))
    .force('collide', forceCollide(14))
    .force('center', forceCenter(0, 0))
    .stop();
  for (let i = 0; i < 300; i++) sim.tick();
  const xs = nodes.map((n) => n.x ?? 0), ys = nodes.map((n) => n.y ?? 0);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY, 1);
  const out = new Map<number, Point>();
  nodes.forEach((n) => out.set(n.id, {
    x: 0.5 + ((n.x ?? 0) - (minX + maxX) / 2) / span,
    y: 0.5 + ((n.y ?? 0) - (minY + maxY) / 2) / span,
  }));
  cache.set(g.id, out);
  return out;
}

const LABEL_COLORS: Record<string, string> = {
  sky: '#bfe3ff', cloud: '#e8eef3', water: '#5aa9e6', sand: '#f1d9a0', grass: '#9fd97b', tree: '#3f8f3a', mountain: '#9a8f86',
  road: '#8a8a8a', sidewalk: '#c9c9c9', building: '#b07b5a', flower: '#f2a7d0', cow: '#6b4f3a', sheep: '#f5f5f0', person: '#f4b183',
  boat: '#2f4f7f', umbrella: '#ff6f61', bird: '#ffd34e', car: '#d33f49', bicycle: '#5e548e', sign: '#ffb000', dog: '#a0522d', '*': '#ffffff',
};
export const labelColor = (l: string) => LABEL_COLORS[l] ?? '#ccc';
