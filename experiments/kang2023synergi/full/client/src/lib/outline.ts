/** Outline tree operations (processes 4 and 5) and reference extraction (tool_6 extract). */
import type { CitationContext, OutlineNode, Reference, ThreadNode, ThreadRun } from '../types';

let counter = 0;
export const uid = (p = 'o') => `${p}${Date.now().toString(36)}${(counter++).toString(36)}`;

export function clone(n: OutlineNode): OutlineNode {
  return JSON.parse(JSON.stringify(n));
}

export function find(root: OutlineNode, id: string): { node: OutlineNode; parent: OutlineNode | null; index: number } | null {
  if (root.id === id) return { node: root, parent: null, index: -1 };
  for (let i = 0; i < root.children.length; i++) {
    const c = root.children[i];
    if (c.id === id) return { node: c, parent: root, index: i };
    const f = find(c, id);
    if (f) return f;
  }
  return null;
}

export function contains(node: OutlineNode, id: string): boolean {
  return node.id === id || node.children.some((c) => contains(c, id));
}

export type DropPos = 'before' | 'after' | 'inside';

/** Insert `items` relative to target node (returns new tree). */
export function insertAt(root: OutlineNode, targetId: string, pos: DropPos, items: OutlineNode[]): OutlineNode {
  const r = clone(root);
  const f = find(r, targetId);
  if (!f) return r;
  if (pos === 'inside' || !f.parent) f.node.children.push(...items);
  else f.parent.children.splice(pos === 'before' ? f.index : f.index + 1, 0, ...items);
  return r;
}

export function remove(root: OutlineNode, id: string): { root: OutlineNode; removed: OutlineNode | null } {
  const r = clone(root);
  const f = find(r, id);
  if (!f || !f.parent) return { root: r, removed: null };
  f.parent.children.splice(f.index, 1);
  return { root: r, removed: f.node };
}

export function move(root: OutlineNode, id: string, targetId: string, pos: DropPos): OutlineNode {
  const src = find(root, id);
  if (!src || contains(src.node, targetId)) return root; // can't drop into itself
  const { root: without, removed } = remove(root, id);
  return removed ? insertAt(without, targetId, pos, [removed]) : root;
}

export function update(root: OutlineNode, id: string, patch: Partial<OutlineNode>): OutlineNode {
  const r = clone(root);
  const f = find(r, id);
  if (f) Object.assign(f.node, patch);
  return r;
}

/** Merge threads: the first absorbs the children of the others. */
export function merge(root: OutlineNode, ids: string[]): OutlineNode {
  if (ids.length < 2) return root;
  let r = clone(root);
  const target = find(r, ids[0])?.node;
  if (!target) return r;
  const labels = [target.label];
  for (const id of ids.slice(1)) {
    if (contains(target, id)) continue;
    const res = remove(r, id);
    if (!res.removed) continue;
    r = res.root;
    labels.push(res.removed.label);
    const t = find(r, ids[0])!.node;
    t.children.push(...res.removed.children);
  }
  return update(r, ids[0], { label: labels.filter(Boolean).join(' / ') });
}

/** Convert a recommended thread (thread_hierarchy_2 node) into outline nodes (selected_nodes -> outline). */
export function threadToOutline(t: ThreadNode, run: ThreadRun): OutlineNode {
  const children: OutlineNode[] = t.children.length
    ? t.children.map((c) => threadToOutline(c, run))
    : t.contextIds.map((id) => contextToOutline(run.contexts![id]));
  return { id: uid('t'), kind: 'thread', label: t.label || 'Untitled thread', children };
}

export function contextToOutline(c: CitationContext): OutlineNode {
  return { id: uid('c'), kind: 'context', context: c, children: [] };
}

export function allContexts(n: OutlineNode): CitationContext[] {
  return [...(n.context ? [n.context] : []), ...n.children.flatMap(allContexts)];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 50);

/** tool_6 extract: outline -> references (source papers and the papers their sentences cite). */
export function deriveReferences(outline: OutlineNode): Reference[] {
  const refs = new Map<string, Reference>();
  for (const c of allContexts(outline)) {
    const w = c.sourceWork;
    const sk = `w:${w.id}`;
    if (!refs.has(sk))
      refs.set(sk, {
        key: sk,
        title: w.title,
        detail: [w.authors.slice(0, 3).join(', ') + (w.authors.length > 3 ? ' et al.' : ''), w.year, w.venue]
          .filter(Boolean)
          .join(' · '),
        role: 'source',
        work: w,
        contextIds: [],
      });
    refs.get(sk)!.contextIds.push(c.id);
    for (const b of c.cited) {
      const k = b.work ? `w:${b.work.id}` : `b:${norm(b.raw)}`;
      if (!refs.has(k))
        refs.set(k, { key: k, title: b.work?.title || b.raw, detail: b.year || '', role: 'cited', work: b.work, raw: b.raw, contextIds: [] });
      refs.get(k)!.contextIds.push(c.id);
    }
  }
  return [...refs.values()].sort((a, b) => b.contextIds.length - a.contextIds.length || a.title.localeCompare(b.title));
}
