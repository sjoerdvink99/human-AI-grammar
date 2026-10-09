import type { Themes, ThemeGraph } from "./types";

/** r38: graph config */
export interface GraphConfig {
  minShared: number;
  showUnlinked: boolean;
}

/** tool_1 compose: r9 + r21 + r31 -> r39. Level-1 nodes are themes, level-2 nodes are drill-down sub-themes,
 * edges connect a theme to a sub-theme when they share at least minShared documents. */
export function composeThemeGraph(themes: Themes, sub: Themes | null, cfg: GraphConfig): ThemeGraph {
  const groups = (t: Themes) => {
    const k = t.names.length;
    return Array.from({ length: k }, (_, j) => t.docs.filter((_, i) => t.assignments[i] === j).map((d) => d.rowId));
  };
  const g1 = groups(themes);
  const nodes: ThemeGraph["nodes"] = g1.map((rowIds, j) => ({ id: `t${j}`, level: 1, cluster: j, label: themes.names[j], rowIds }));
  const edges: ThemeGraph["edges"] = [];
  if (sub) {
    const g2 = groups(sub);
    g2.forEach((rowIds, j) => nodes.push({ id: `s${j}`, level: 2, cluster: j, label: sub.names[j], rowIds }));
    g1.forEach((a, i) =>
      g2.forEach((b, j) => {
        const shared = a.filter((x) => b.includes(x));
        if (shared.length >= Math.max(1, cfg.minShared)) edges.push({ from: `t${i}`, to: `s${j}`, rowIds: shared });
      })
    );
  }
  const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
  return {
    nodes: cfg.showUnlinked || !sub ? nodes : nodes.filter((n) => linked.has(n.id)),
    edges,
  };
}
