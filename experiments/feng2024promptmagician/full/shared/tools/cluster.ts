/**
 * [tool assign] image_layout -> image_clusters (hierarchical, graph)
 * Agglomerative clustering (average linkage, Euclidean on the layout) producing a
 * dendrogram, then cut at several levels for semantic zoom.
 */
export interface DendroNode {
  id: number;
  left?: number;
  right?: number;
  members: number[];
  height: number;
}

export function agglomerativeCluster(points: { x: number; y: number }[]): DendroNode[] {
  const nodes: DendroNode[] = points.map((_, i) => ({ id: i, members: [i], height: 0 }));
  let active = nodes.map((n) => n.id);
  const dist = (a: DendroNode, b: DendroNode) => {
    let s = 0;
    for (const i of a.members) for (const j of b.members) s += Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
    return s / (a.members.length * b.members.length);
  };
  const cache = new Map<string, number>();
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  while (active.length > 1) {
    let best = Infinity, bi = -1, bj = -1;
    for (let i = 0; i < active.length; i++)
      for (let j = i + 1; j < active.length; j++) {
        const k = key(active[i], active[j]);
        let d = cache.get(k);
        if (d === undefined) { d = dist(nodes[active[i]], nodes[active[j]]); cache.set(k, d); }
        if (d < best) { best = d; bi = active[i]; bj = active[j]; }
      }
    const node: DendroNode = {
      id: nodes.length, left: bi, right: bj, height: best,
      members: [...nodes[bi].members, ...nodes[bj].members],
    };
    nodes.push(node);
    active = active.filter((a) => a !== bi && a !== bj).concat(node.id);
  }
  return nodes;
}

/** Cut the dendrogram into (at most) k clusters; returns lists of node ids. */
export function cutTree(nodes: DendroNode[], k: number): number[] {
  if (nodes.length === 0) return [];
  let frontier = [nodes.length - 1];
  while (frontier.length < k) {
    // split the highest internal node
    let idx = -1, h = -1;
    frontier.forEach((id, i) => {
      const n = nodes[id];
      if (n.left !== undefined && n.height > h) { h = n.height; idx = i; }
    });
    if (idx < 0) break;
    const n = nodes[frontier[idx]];
    frontier.splice(idx, 1, n.left!, n.right!);
  }
  return frontier;
}

export interface Cut {
  k: number;
  groups: { nodeId: number; members: number[]; cx: number; cy: number; parentIndex?: number }[];
}

/** Cuts at several levels; each group's members are sorted by distance to the centroid. */
export function cutLevels(points: { x: number; y: number }[], nodes: DendroNode[], ks: number[]): Cut[] {
  const cuts: Cut[] = [];
  for (const k of ks) {
    const ids = cutTree(nodes, Math.min(k, points.length));
    const groups = ids.map((nodeId) => {
      const m = nodes[nodeId].members;
      const cx = m.reduce((s, i) => s + points[i].x, 0) / m.length;
      const cy = m.reduce((s, i) => s + points[i].y, 0) / m.length;
      const members = [...m].sort(
        (a, b) => Math.hypot(points[a].x - cx, points[a].y - cy) - Math.hypot(points[b].x - cx, points[b].y - cy),
      );
      let parentIndex: number | undefined;
      const prev = cuts[cuts.length - 1];
      if (prev) parentIndex = prev.groups.findIndex((g) => g.members.includes(members[0]));
      return { nodeId, members, cx, cy, parentIndex };
    });
    cuts.push({ k, groups });
  }
  return cuts;
}
