import type { Graph, QueryGraph } from './types';

export interface Point { x: number; y: number }

export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * [tool extract]: (source_graph_1) + (query_region_1: selection spatial) -> (query_graph_1: instruction graph)
 * The query is the subgraph induced by the nodes whose positions fall inside the lasso polygon.
 */
export function extractQueryGraph(
  source: Graph,
  positions: Map<number, Point>,
  queryRegion: Point[],
): QueryGraph {
  const inside = new Set(
    source.nodes.filter((n) => {
      const p = positions.get(n.id);
      return p !== undefined && queryRegion.length >= 3 && pointInPolygon(p, queryRegion);
    }).map((n) => n.id),
  );
  return {
    sourceGraphId: source.id,
    nodes: source.nodes.filter((n) => inside.has(n.id)).map((n) => ({ ...n })),
    edges: source.edges.filter(([a, b]) => inside.has(a) && inside.has(b)).map(([a, b]) => [a, b]),
  };
}
