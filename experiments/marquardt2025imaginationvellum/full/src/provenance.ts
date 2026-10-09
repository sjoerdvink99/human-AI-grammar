// Process 12 tool extract: provenance_links (graph) of the items and tags that contributed to an item.
import type { CanvasItem, ProvRelation } from './types.ts';

export interface ProvNode {
  itemId: string;
  depth: number;
}
export interface ProvLink {
  from: string; // contributing item id (tag items included)
  to: string; // item it contributed to
  relation: ProvRelation | 'tag';
  weight?: number;
  depth: number;
}
export interface ProvenanceGraph {
  root: string;
  nodes: ProvNode[];
  links: ProvLink[];
  /** contributing tags whose tag item no longer exists, or global tags */
  looseTags: { text: string; weight: number; global: boolean; to: string }[];
}

export function extractProvenance(rootId: string, items: CanvasItem[]): ProvenanceGraph {
  const byId = new Map(items.map((i) => [i.id, i]));
  const nodes: ProvNode[] = [{ itemId: rootId, depth: 0 }];
  const links: ProvLink[] = [];
  const looseTags: ProvenanceGraph['looseTags'] = [];
  const seen = new Set([rootId]);
  const queue: ProvNode[] = [{ itemId: rootId, depth: 0 }];
  while (queue.length) {
    const { itemId, depth } = queue.shift()!;
    const prov = byId.get(itemId)?.provenance;
    if (!prov) continue;
    for (const s of prov.sources) {
      if (!byId.has(s.itemId)) continue;
      links.push({ from: s.itemId, to: itemId, relation: s.relation, depth: depth + 1 });
      if (!seen.has(s.itemId)) {
        seen.add(s.itemId);
        nodes.push({ itemId: s.itemId, depth: depth + 1 });
        queue.push({ itemId: s.itemId, depth: depth + 1 });
      }
    }
    for (const t of prov.tags) {
      if (t.tagId && byId.has(t.tagId)) {
        links.push({ from: t.tagId, to: itemId, relation: 'tag', weight: t.weight, depth: depth + 1 });
        if (!seen.has(t.tagId)) {
          seen.add(t.tagId);
          nodes.push({ itemId: t.tagId, depth: depth + 1 });
        }
      } else if (!looseTags.some((l) => l.text === t.text && l.to === itemId)) {
        looseTags.push({ text: t.text, weight: t.weight, global: t.global, to: itemId });
      }
    }
  }
  return { root: rootId, nodes, links, looseTags };
}

export const RELATION_COLORS: Record<ProvLink['relation'], string> = {
  source: '#1c7ed6',
  style: '#ae3ec9',
  part: '#e8590c',
  context: '#2f9e44',
  tag: '#f08c00',
};
