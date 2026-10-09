// tool_1 — block synchronization: pure operations on the prompt tree.
import type { PromptBlock, PromptTree } from '../types.ts';

let counter = 0;
export const newId = () => `b${Date.now().toString(36)}${(counter++).toString(36)}`;

export interface FlatBlock { block: PromptBlock; depth: number; index: number; parentId: string | null }

/** Pre-order traversal; `index` is the 1-based block index used in serialized prompts. */
export function flatten(tree: PromptTree): FlatBlock[] {
  const out: FlatBlock[] = [];
  const walk = (ids: string[], depth: number, parentId: string | null) => {
    for (const id of ids) {
      const block = tree.blocks[id];
      if (!block) continue;
      out.push({ block, depth, index: out.length + 1, parentId });
      walk(block.children, depth + 1, id);
    }
  };
  walk(tree.rootIds, 0, null);
  return out;
}

export function parentOf(tree: PromptTree, id: string): string | null {
  for (const b of Object.values(tree.blocks)) if (b.children.includes(id)) return b.id;
  return null;
}

function siblings(tree: PromptTree, parentId: string | null): string[] {
  return parentId ? tree.blocks[parentId].children : tree.rootIds;
}

function withSiblings(tree: PromptTree, parentId: string | null, ids: string[]): PromptTree {
  if (!parentId) return { ...tree, rootIds: ids };
  return { ...tree, blocks: { ...tree.blocks, [parentId]: { ...tree.blocks[parentId], children: ids } } };
}

export function descendants(tree: PromptTree, id: string): string[] {
  const b = tree.blocks[id];
  if (!b) return [];
  return b.children.flatMap((c) => [c, ...descendants(tree, c)]);
}

export function setText(tree: PromptTree, id: string, text: string): PromptTree {
  const b = tree.blocks[id];
  return { ...tree, blocks: { ...tree.blocks, [id]: { ...b, text, flag: b.flag === 'new' ? 'new' : 'edited' } } };
}

/** Insert a new block after `afterId` (same parent), or as last root when afterId is null. */
export function insertAfter(tree: PromptTree, afterId: string | null, text = '', flag: PromptBlock['flag'] = 'new'): [PromptTree, string] {
  const id = newId();
  const block: PromptBlock = { id, text, children: [], flag };
  let t: PromptTree = { ...tree, blocks: { ...tree.blocks, [id]: block } };
  const parentId = afterId ? parentOf(tree, afterId) : null;
  const sibs = [...siblings(t, parentId)];
  const pos = afterId ? sibs.indexOf(afterId) + 1 : sibs.length;
  sibs.splice(pos, 0, id);
  t = withSiblings(t, parentId, sibs);
  return [t, id];
}

export function insertChild(tree: PromptTree, parentId: string, text = '', at?: number, flag: PromptBlock['flag'] = 'new'): [PromptTree, string] {
  const id = newId();
  const parent = tree.blocks[parentId];
  const children = [...parent.children];
  children.splice(at ?? children.length, 0, id);
  return [{ ...tree, blocks: { ...tree.blocks, [id]: { id, text, children: [], flag }, [parentId]: { ...parent, children } } }, id];
}

export function removeBlock(tree: PromptTree, id: string): PromptTree {
  const parentId = parentOf(tree, id);
  let t = withSiblings(tree, parentId, siblings(tree, parentId).filter((x) => x !== id));
  const blocks = { ...t.blocks };
  for (const d of [id, ...descendants(tree, id)]) delete blocks[d];
  t = { ...t, blocks };
  return t;
}

export function duplicateBlock(tree: PromptTree, id: string): [PromptTree, Record<string, string>] {
  const idMap: Record<string, string> = {};
  const blocks = { ...tree.blocks };
  const copy = (srcId: string): string => {
    const src = tree.blocks[srcId];
    const nid = newId();
    idMap[srcId] = nid;
    blocks[nid] = { ...src, id: nid, flag: 'new', codeEdited: false, children: src.children.map(copy) };
    return nid;
  };
  const nid = copy(id);
  const parentId = parentOf(tree, id);
  const sibs = [...siblings(tree, parentId)];
  sibs.splice(sibs.indexOf(id) + 1, 0, nid);
  return [withSiblings({ ...tree, blocks }, parentId, sibs), idMap];
}

const markMoved = (t: PromptTree, id: string): PromptTree => ({
  ...t, blocks: { ...t.blocks, [id]: { ...t.blocks[id], flag: t.blocks[id].flag === 'new' ? 'new' : 'moved' } },
});

export function moveBlock(tree: PromptTree, id: string, dir: -1 | 1): PromptTree {
  const parentId = parentOf(tree, id);
  const sibs = [...siblings(tree, parentId)];
  const i = sibs.indexOf(id);
  const j = i + dir;
  if (j < 0 || j >= sibs.length) return tree;
  [sibs[i], sibs[j]] = [sibs[j], sibs[i]];
  return markMoved(withSiblings(tree, parentId, sibs), id);
}

/** Make the block a child of its previous sibling. */
export function indentBlock(tree: PromptTree, id: string): PromptTree {
  const parentId = parentOf(tree, id);
  const sibs = siblings(tree, parentId);
  const i = sibs.indexOf(id);
  if (i <= 0) return tree;
  const prev = sibs[i - 1];
  let t = withSiblings(tree, parentId, sibs.filter((x) => x !== id));
  t = { ...t, blocks: { ...t.blocks, [prev]: { ...t.blocks[prev], children: [...t.blocks[prev].children, id] } } };
  return markMoved(t, id);
}

/** Move the block up one level, right after its parent. */
export function outdentBlock(tree: PromptTree, id: string): PromptTree {
  const parentId = parentOf(tree, id);
  if (!parentId) return tree;
  const grand = parentOf(tree, parentId);
  let t = withSiblings(tree, parentId, tree.blocks[parentId].children.filter((x) => x !== id));
  const gs = [...siblings(t, grand)];
  gs.splice(gs.indexOf(parentId) + 1, 0, id);
  t = withSiblings(t, grand, gs);
  return markMoved(t, id);
}

export function clearFlags(tree: PromptTree): PromptTree {
  const blocks: Record<string, PromptBlock> = {};
  for (const [id, b] of Object.entries(tree.blocks)) blocks[id] = { ...b, flag: undefined, codeEdited: false };
  return { ...tree, blocks };
}
