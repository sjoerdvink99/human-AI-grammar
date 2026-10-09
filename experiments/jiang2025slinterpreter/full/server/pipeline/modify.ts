// [tool_1 modify]: knowledge_graph_n + metapath_strategy -> knowledge_graph_n+1
import type { InterpretivePath, KG, MetapathStrategy } from '../../shared/types.ts';

export function edgesToRemove(kg: KG, strategy: MetapathStrategy, paths: InterpretivePath[]): Set<string> {
  const ids = new Set<string>();
  switch (strategy.scope) {
    case 'path_edges':
      for (const id of strategy.edgeIds ?? []) ids.add(id);
      break;
    case 'relation_via_node':
      if (!strategy.nodeId || !strategy.relation) throw new Error('relation_via_node needs nodeId and relation');
      for (const e of kg.edges)
        if (e.relation === strategy.relation && (e.source === strategy.nodeId || e.target === strategy.nodeId)) ids.add(e.id);
      break;
    case 'metapath_via_node':
      if (!strategy.nodeId) throw new Error('metapath_via_node needs nodeId');
      for (const p of paths)
        if (p.metapath === strategy.metapath && p.nodes.includes(strategy.nodeId))
          p.edgeIds.forEach((id, i) => {
            if (p.nodes[i] === strategy.nodeId || p.nodes[i + 1] === strategy.nodeId) ids.add(id);
          });
      break;
    case 'metapath_all':
      for (const p of paths) if (p.metapath === strategy.metapath) p.edgeIds.forEach((id) => ids.add(id));
      break;
  }
  const existing = new Set(kg.edges.map((e) => e.id));
  return new Set([...ids].filter((id) => existing.has(id)));
}

export function applyStrategy(kg: KG, strategy: MetapathStrategy, paths: InterpretivePath[]): { kg: KG; removed: string[] } {
  const ids = edgesToRemove(kg, strategy, paths);
  return { kg: { nodes: kg.nodes, edges: kg.edges.filter((e) => !ids.has(e.id)) }, removed: [...ids] };
}
