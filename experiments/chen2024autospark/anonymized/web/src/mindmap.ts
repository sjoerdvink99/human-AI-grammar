// tool_2 compose: every change to r6 (the mind map) goes through these pure functions,
// each producing the next version of the graph.
import type { Attribute, ImageSource, MindMap, MindNode } from '../../shared/types';

let counter = 0;
const uid = (p: string) => `${p}-${Date.now().toString(36)}-${(counter++).toString(36)}`;

const bump = (map: MindMap, nodes: MindNode[]): MindMap => ({ version: map.version + 1, nodes });

/** P2: r5 brief → r6_1 with a single root node. */
export function createRoot(brief: string): { map: MindMap; rootId: string } {
  const root: MindNode = { id: uid('brief'), parentId: null, kind: 'brief', text: brief };
  return { map: { version: 1, nodes: [root] }, rootId: root.id };
}

/** P2: r10 ideas → r6_2, children of the selected node. */
export function addIdeas(map: MindMap, parentId: string, ideas: string[], concepts: string[]): MindMap {
  const add = ideas.map<MindNode>((text) => ({ id: uid('idea'), parentId, kind: 'idea', text, concepts }));
  return bump(map, [...map.nodes, ...add]);
}

/** P3 (r12), P4 (r20), P5 (r21): images attached under a node. */
export function addImages(map: MindMap, parentId: string, images: { url: string; caption: string; source: ImageSource; libraryItemId?: string }[]): MindMap {
  const add = images.map<MindNode>((im) => ({ id: uid('img'), parentId, kind: 'image', text: im.caption, image: im.url, source: im.source, libraryItemId: im.libraryItemId }));
  return bump(map, [...map.nodes, ...add]);
}

/** P3 (r14), P5 (r23): attributes attached under their image node. */
export function addAttributes(map: MindMap, imageNodeId: string, attrs: Attribute[]): MindMap {
  const add = attrs.map<MindNode>((a) => ({ id: uid('attr'), parentId: imageNodeId, kind: 'attribute', text: a.value, attribute: a }));
  return bump(map, [...map.nodes, ...add]);
}

export function removeNode(map: MindMap, id: string): MindMap {
  const drop = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const n of map.nodes) if (n.parentId && drop.has(n.parentId) && !drop.has(n.id)) (drop.add(n.id), (grew = true));
  }
  return bump(map, map.nodes.filter((n) => !drop.has(n.id)));
}

export function pathTo(map: MindMap, id: string): MindNode[] {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const out: MindNode[] = [];
  let cur = byId.get(id);
  while (cur) {
    out.unshift(cur);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return out;
}

export const childrenOf = (map: MindMap, id: string) => map.nodes.filter((n) => n.parentId === id);

const HEIGHT: Record<MindNode['kind'], number> = { brief: 60, idea: 44, image: 112, attribute: 34 };
const COL = 250;

/** Horizontal tree layout: leaves are stacked, parents centred on their children. */
export function layout(map: MindMap): Map<string, { x: number; y: number }> {
  const pos = new Map<string, { x: number; y: number }>();
  const kids = new Map<string | null, MindNode[]>();
  for (const n of map.nodes) kids.set(n.parentId, [...(kids.get(n.parentId) ?? []), n]);
  let cursor = 0;
  const place = (n: MindNode, depth: number): number => {
    const ch = kids.get(n.id) ?? [];
    let y: number;
    if (!ch.length) {
      y = cursor + HEIGHT[n.kind] / 2;
      cursor += HEIGHT[n.kind] + 14;
    } else {
      const ys = ch.map((c) => place(c, depth + 1));
      y = (ys[0] + ys[ys.length - 1]) / 2;
    }
    pos.set(n.id, { x: depth * COL, y: y - HEIGHT[n.kind] / 2 });
    return y;
  };
  for (const r of kids.get(null) ?? []) place(r, 0);
  return pos;
}
