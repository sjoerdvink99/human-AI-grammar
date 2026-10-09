import type { RouteGraph, RouteNode, RouteStep } from '../types';

/** (route_1: artifact graph) — the seed route: the target node alone, no steps. */
export function seedRoute(product: string, availability?: 'in_stock' | 'not_in_stock'): RouteGraph {
  return {
    id: 'route_1',
    source: 'seed',
    nodes: [{ id: 'n0', structure: product.trim(), role: 'target', availability }],
    steps: [],
  };
}

export function nodeById(route: RouteGraph, id: string): RouteNode | undefined {
  return route.nodes.find((n) => n.id === id);
}

export function stepProducing(route: RouteGraph, id: string): RouteStep | undefined {
  return route.steps.find((s) => s.productId === id);
}

export function leafIds(route: RouteGraph): string[] {
  return route.nodes.filter((n) => !stepProducing(route, n.id)).map((n) => n.id);
}

export function routeDepth(route: RouteGraph): number {
  const walk = (id: string, seen: Set<string>): number => {
    if (seen.has(id)) return 0;
    const step = stepProducing(route, id);
    if (!step) return 0;
    const next = new Set([...seen, id]);
    return 1 + Math.max(0, ...step.reactantIds.map((r) => walk(r, next)));
  };
  const root = route.nodes[0];
  return root ? walk(root.id, new Set()) : 0;
}

/** Layered top-down layout: depth from the target decides the row. */
export interface LaidOutNode extends RouteNode {
  depth: number;
  x: number;
  y: number;
}

export interface Layout {
  nodes: LaidOutNode[];
  edges: { from: LaidOutNode; to: LaidOutNode; step: RouteStep }[];
  width: number;
  height: number;
}

const NODE_W = 150;
const NODE_H = 58;
const GAP_X = 28;
const GAP_Y = 96;

export function layoutRoute(route: RouteGraph): Layout {
  const depths = new Map<string, number>();
  const root = route.nodes[0];
  if (root) {
    const walk = (id: string, d: number, seen: Set<string>) => {
      if (seen.has(id)) return;
      depths.set(id, Math.max(depths.get(id) ?? 0, d));
      const step = stepProducing(route, id);
      if (!step) return;
      for (const r of step.reactantIds) walk(r, d + 1, new Set([...seen, id]));
    };
    walk(root.id, 0, new Set());
  }
  for (const n of route.nodes) if (!depths.has(n.id)) depths.set(n.id, 0);

  const rows = new Map<number, RouteNode[]>();
  for (const n of route.nodes) {
    const d = depths.get(n.id) ?? 0;
    if (!rows.has(d)) rows.set(d, []);
    rows.get(d)!.push(n);
  }

  const widest = Math.max(1, ...[...rows.values()].map((r) => r.length));
  const width = widest * NODE_W + (widest + 1) * GAP_X;
  const laid: LaidOutNode[] = [];
  for (const [depth, group] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
    const rowWidth = group.length * NODE_W + (group.length - 1) * GAP_X;
    const startX = (width - rowWidth) / 2;
    group.forEach((n, i) => {
      laid.push({
        ...n,
        depth,
        x: startX + i * (NODE_W + GAP_X),
        y: GAP_Y * 0.4 + depth * GAP_Y,
      });
    });
  }

  const byId = new Map(laid.map((n) => [n.id, n]));
  const edges: Layout['edges'] = [];
  for (const step of route.steps) {
    const to = byId.get(step.productId);
    if (!to) continue;
    for (const r of step.reactantIds) {
      const from = byId.get(r);
      if (from) edges.push({ from, to, step });
    }
  }
  const depth = Math.max(0, ...laid.map((n) => n.depth));
  return { nodes: laid, edges, width, height: GAP_Y * 0.4 + depth * GAP_Y + NODE_H + GAP_Y * 0.5 };
}

export const NODE_SIZE = { w: NODE_W, h: NODE_H };
