import type { Categorization, CategoryFlow, FlowExtent, FlowLink, FlowNode, RefineOutput } from '../types';

export const NOT_REFINED = 'not refined';
export const NOT_RETRIEVED = 'not retrieved by follow-up';

/**
 * tool_1 compose: retrieved_documents + category_memberships + nested_category_memberships + flow_extent
 * -> category_flow (a layered graph: [root] → category → nested category).
 */
export function composeFlow(cat: Categorization, refine: RefineOutput, extent: FlowExtent): CategoryFlow {
  const nodes = new Map<string, FlowNode>();
  const links = new Map<string, FlowLink>();
  const addNode = (id: string, label: string, level: number) => {
    if (!nodes.has(id)) nodes.set(id, { id, label, level });
  };
  const addLink = (source: string, target: string, row: number) => {
    const key = `${source}→${target}`;
    const l = links.get(key) ?? { source, target, rows: [] };
    l.rows.push(row);
    links.set(key, l);
  };
  const nestedByRow = new Map(refine.rows.map((r, i) => [r, refine.memberships[i]]));
  const offset = extent.includeRoot ? 1 : 0;

  cat.rows.forEach((row, i) => {
    const c = cat.memberships[i];
    const chosen = refine.chosen.includes(c);
    if (!chosen && !extent.showUnselected) return;
    const catId = `c${c}`;
    addNode(catId, cat.names[c], offset);
    if (extent.includeRoot) {
      addNode('root', 'retrieved documents', 0);
      addLink('root', catId, row);
    }
    let target: string | null = null;
    if (!chosen) {
      target = 'x:unrefined';
      addNode(target, NOT_REFINED, offset + 1);
    } else if (nestedByRow.has(row)) {
      const n = nestedByRow.get(row)!;
      target = `n${n}`;
      addNode(target, refine.names[n], offset + 1);
    } else if (extent.showNotRetrieved) {
      target = 'x:notretrieved';
      addNode(target, NOT_RETRIEVED, offset + 1);
    }
    if (target) addLink(catId, target, row);
  });

  const kept = [...links.values()].filter((l) => l.rows.length >= extent.minLink);
  const used = new Set(kept.flatMap((l) => [l.source, l.target]));
  return { nodes: [...nodes.values()].filter((n) => used.has(n.id)), links: kept };
}

/** P8 tool_1 select: category_flow + flow_selection -> flow_documents */
export function flowDocuments(flow: CategoryFlow, sel: { type: 'node' | 'link'; id: string } | null): number[] {
  if (!sel) return [];
  if (sel.type === 'link') return flow.links.find((l) => `${l.source}→${l.target}` === sel.id)?.rows ?? [];
  const incoming = flow.links.filter((l) => l.target === sel.id);
  const outgoing = flow.links.filter((l) => l.source === sel.id);
  const rows = (incoming.length ? incoming : outgoing).flatMap((l) => l.rows);
  return [...new Set(rows)];
}
