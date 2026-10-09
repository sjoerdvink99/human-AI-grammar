import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force';
import type { Graph } from '../shared/types';

export interface Pos { x: number; y: number }

/** Static force layout: run the simulation to rest and return positions by node id. */
export function forceLayout(g: Graph, width: number, height: number): Map<string, Pos> {
  type N = SimulationNodeDatum & { id: string; cluster?: number };
  const nodes: N[] = g.nodes.map((n, i) => ({ id: n.id, cluster: n.cluster, x: width / 2 + Math.cos(i) * 60, y: height / 2 + Math.sin(i) * 60 }));
  const ids = new Set(nodes.map((n) => n.id));
  const links = g.edges.filter((e) => ids.has(e.source) && ids.has(e.target)).map((e) => ({ source: e.source, target: e.target, w: e.weight }));
  const k = Math.max(1, new Set(g.nodes.map((n) => n.cluster ?? 0)).size);
  const anchor = (c = 0) => ({ x: width / 2 + Math.cos((2 * Math.PI * c) / k) * width * 0.3, y: height / 2 + Math.sin((2 * Math.PI * c) / k) * height * 0.28 });
  const sim = forceSimulation(nodes)
    .force('charge', forceManyBody().strength(-220))
    .force('link', forceLink(links).id((d) => (d as N).id).distance(70).strength((l) => Math.min(0.6, 0.08 * (l as { w: number }).w)))
    .force('x', forceX<N>((d) => anchor(d.cluster).x).strength(0.12))
    .force('y', forceY<N>((d) => anchor(d.cluster).y).strength(0.12))
    .force('collide', forceCollide(38))
    .stop();
  for (let i = 0; i < 300; i++) sim.tick();
  const pad = 50;
  return new Map(nodes.map((n) => [n.id, {
    x: Math.max(pad, Math.min(width - pad, n.x ?? 0)),
    y: Math.max(pad / 2, Math.min(height - pad / 2, n.y ?? 0)),
  }]));
}

export const PALETTE = ['#2f6f9f', '#c2603a', '#3c8d5a', '#8a5bb0', '#b8902a', '#3a9aa0', '#a8476e', '#6b6b6b'];

/** For display: keep each node's strongest links only, so dense co-occurrence graphs stay readable. */
export function strongestEdges<E extends { source: string; target: string; weight: number }>(edges: E[], perNode = 3): E[] {
  const keep = new Set<E>();
  const by = new Map<string, E[]>();
  for (const e of edges) for (const id of [e.source, e.target]) by.set(id, [...(by.get(id) ?? []), e]);
  for (const list of by.values()) list.sort((a, b) => b.weight - a.weight).slice(0, perNode).forEach((e) => keep.add(e));
  return edges.filter((e) => keep.has(e));
}
