// Outline tree operations: human compose (process 4) and human modify (process 5).
import type { CitationContext, OutlineNode, ThreadNode } from "../../shared/types";

export const uid = () => Math.random().toString(36).slice(2, 10);

export const emptyOutline = (): OutlineNode => ({ id: "root", text: "Outline", contextIds: [], children: [] });

/** Turn a thread into an outline section; contexts not covered by sub-threads attach to the section. */
export function threadToOutline(t: ThreadNode): OutlineNode {
  const covered = new Set(t.children.flatMap((c) => c.contextIds));
  return {
    id: uid(),
    text: t.label ?? "Thread",
    contextIds: t.contextIds.filter((id) => !covered.has(id)),
    children: t.children.map(threadToOutline),
  };
}

export function contextToOutline(c: CitationContext): OutlineNode {
  return { id: uid(), text: c.sentence, contextIds: [c.id], children: [] };
}

type Fn = (n: OutlineNode) => OutlineNode;

export function mapTree(root: OutlineNode, fn: Fn): OutlineNode {
  const r = fn(root);
  return { ...r, children: r.children.map((c) => mapTree(c, fn)) };
}

export function updateNode(root: OutlineNode, id: string, patch: Partial<OutlineNode>) {
  return mapTree(root, (n) => (n.id === id ? { ...n, ...patch } : n));
}

export function appendChildren(root: OutlineNode, parentId: string, nodes: OutlineNode[]) {
  return mapTree(root, (n) => (n.id === parentId ? { ...n, children: [...n.children, ...nodes] } : n));
}

export function removeNode(root: OutlineNode, id: string): OutlineNode {
  return mapTree(root, (n) => ({ ...n, children: n.children.filter((c) => c.id !== id) }));
}

function findParent(root: OutlineNode, id: string): OutlineNode | undefined {
  if (root.children.some((c) => c.id === id)) return root;
  for (const c of root.children) {
    const p = findParent(c, id);
    if (p) return p;
  }
  return undefined;
}

export function findNode(root: OutlineNode, id: string): OutlineNode | undefined {
  if (root.id === id) return root;
  for (const c of root.children) {
    const f = findNode(c, id);
    if (f) return f;
  }
  return undefined;
}

export function moveNode(root: OutlineNode, id: string, dir: -1 | 1): OutlineNode {
  const parent = findParent(root, id);
  if (!parent) return root;
  const i = parent.children.findIndex((c) => c.id === id);
  const j = i + dir;
  if (j < 0 || j >= parent.children.length) return root;
  const kids = [...parent.children];
  [kids[i], kids[j]] = [kids[j], kids[i]];
  return updateNode(root, parent.id, { children: kids });
}

/** Make the node a child of its previous sibling. */
export function indentNode(root: OutlineNode, id: string): OutlineNode {
  const parent = findParent(root, id);
  if (!parent) return root;
  const i = parent.children.findIndex((c) => c.id === id);
  if (i <= 0) return root;
  const node = parent.children[i];
  const prev = parent.children[i - 1];
  const kids = parent.children.filter((c) => c.id !== id).map((c) => (c.id === prev.id ? { ...prev, children: [...prev.children, node] } : c));
  return updateNode(root, parent.id, { children: kids });
}

/** Move the node up one level, after its parent. */
export function outdentNode(root: OutlineNode, id: string): OutlineNode {
  const parent = findParent(root, id);
  if (!parent || parent.id === root.id) return root;
  const grand = findParent(root, parent.id)!;
  const node = parent.children.find((c) => c.id === id)!;
  const kids: OutlineNode[] = [];
  for (const c of grand.children) {
    if (c.id === parent.id) {
      kids.push({ ...c, children: c.children.filter((k) => k.id !== id) }, node);
    } else kids.push(c);
  }
  return updateNode(root, grand.id, { children: kids });
}

/** Move a node under a new parent (drag and drop). */
export function reparent(root: OutlineNode, id: string, newParentId: string): OutlineNode {
  if (id === newParentId) return root;
  const node = findNode(root, id);
  if (!node || findNode(node, newParentId)) return root; // cannot drop into own subtree
  return appendChildren(removeNode(root, id), newParentId, [node]);
}
