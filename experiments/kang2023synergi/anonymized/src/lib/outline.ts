// r17 outline operations (P4 human compose, P5 human modify) and
// tool_6 extract: r17 -> r19 (papers referenced by the outline).
import type { ClusterNode, Exploration, OutlineNode, Paper } from "../../shared/types.ts";

let n = 0;
export const newId = () => `o${Date.now().toString(36)}${(++n).toString(36)}`;

export const emptyOutline = (): OutlineNode => ({ id: "outline-root", kind: "heading", text: "My outline", children: [] });

/** P3 tool_6 select: r13_2 + r15 -> r16 (all snippets under a cluster) */
export function collectLeaves(node: ClusterNode): string[] {
  return node.snippetId ? [node.snippetId] : node.children.flatMap(collectLeaves);
}

export function findCluster(tree: ClusterNode, id: string): ClusterNode | undefined {
  if (tree.id === id) return tree;
  for (const c of tree.children) {
    const f = findCluster(c, id);
    if (f) return f;
  }
}

/** Convert one cluster (r18 item) from r13_2 into outline nodes. */
export function clusterToOutline(node: ClusterNode, x: Exploration): OutlineNode {
  if (node.snippetId) {
    const s = x.snippets[node.snippetId];
    const papers = [x.papers[s.paperId], s.sourcePaperId !== s.paperId ? x.papers[s.sourcePaperId] : undefined].filter(Boolean) as Paper[];
    return { id: newId(), kind: "snippet", text: s.text, snippet: s, papers, children: [] };
  }
  return { id: newId(), kind: "heading", text: node.label ?? "Untitled", children: node.children.map((c) => clusterToOutline(c, x)) };
}

/** P4 human compose: r17_1 + r18* -> r17_2. Adds the selected clusters under `parentId`. */
export function composeIntoOutline(outline: OutlineNode, clusters: ClusterNode[], x: Exploration, parentId = outline.id): OutlineNode {
  const add = clusters.map((c) => clusterToOutline(c, x));
  return mapNode(outline, parentId, (p) => ({ ...p, children: [...p.children, ...add] }));
}

/** tool_6 extract: r17 -> r19 unique papers, in outline order */
export function extractOutlinePapers(outline: OutlineNode): Paper[] {
  const seen = new Map<string, Paper>();
  const walk = (o: OutlineNode) => {
    for (const p of o.papers ?? []) if (!seen.has(p.paperId)) seen.set(p.paperId, p);
    o.children.forEach(walk);
  };
  walk(outline);
  return [...seen.values()];
}

// ---- P5 human modify operations (each returns a new r17 version) ----

export function mapNode(root: OutlineNode, id: string, f: (n: OutlineNode) => OutlineNode): OutlineNode {
  if (root.id === id) return f(root);
  return { ...root, children: root.children.map((c) => mapNode(c, id, f)) };
}

function findParent(root: OutlineNode, id: string): OutlineNode | undefined {
  for (const c of root.children) {
    if (c.id === id) return root;
    const f = findParent(c, id);
    if (f) return f;
  }
}

export function editText(root: OutlineNode, id: string, text: string) {
  return mapNode(root, id, (n) => ({ ...n, text }));
}

export function removeNode(root: OutlineNode, id: string): OutlineNode {
  return { ...root, children: root.children.filter((c) => c.id !== id).map((c) => removeNode(c, id)) };
}

export function addHeading(root: OutlineNode, parentId: string, text = "New heading"): OutlineNode {
  return mapNode(root, parentId, (p) => ({ ...p, children: [...p.children, { id: newId(), kind: "heading", text, children: [] }] }));
}

export function move(root: OutlineNode, id: string, delta: -1 | 1): OutlineNode {
  const parent = findParent(root, id);
  if (!parent) return root;
  const i = parent.children.findIndex((c) => c.id === id);
  const j = i + delta;
  if (j < 0 || j >= parent.children.length) return root;
  const kids = [...parent.children];
  [kids[i], kids[j]] = [kids[j], kids[i]];
  return mapNode(root, parent.id, (p) => ({ ...p, children: kids }));
}

/** make the node the last child of its previous sibling */
export function indent(root: OutlineNode, id: string): OutlineNode {
  const parent = findParent(root, id);
  if (!parent) return root;
  const i = parent.children.findIndex((c) => c.id === id);
  if (i <= 0) return root;
  const node = parent.children[i];
  const prev = parent.children[i - 1];
  const kids = parent.children.filter((c) => c.id !== id).map((c) => (c.id === prev.id ? { ...c, children: [...c.children, node] } : c));
  return mapNode(root, parent.id, (p) => ({ ...p, children: kids }));
}

/** move the node out of its parent, right after it */
export function outdent(root: OutlineNode, id: string): OutlineNode {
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
  return mapNode(root, grand.id, (g) => ({ ...g, children: kids }));
}

/** move `id` to be the last child of `targetId` (drag and drop); refuses to drop into its own subtree */
export function reparent(root: OutlineNode, id: string, targetId: string): OutlineNode {
  if (id === targetId || id === root.id) return root;
  let node: OutlineNode | undefined;
  const find = (o: OutlineNode) => {
    if (o.id === id) node = o;
    else o.children.forEach(find);
  };
  find(root);
  if (!node) return root;
  const inSubtree = (o: OutlineNode): boolean => o.id === targetId || o.children.some(inSubtree);
  if (inSubtree(node)) return root;
  const moved = node;
  return mapNode(removeNode(root, id), targetId, (t) => ({ ...t, children: [...t.children, moved] }));
}

export function outlineToMarkdown(root: OutlineNode): string {
  const lines: string[] = [];
  const walk = (o: OutlineNode, depth: number) => {
    const pad = "  ".repeat(Math.max(0, depth - 1));
    if (depth > 0) {
      const cite = o.papers?.length ? ` (${o.papers.map((p) => `${p.authors?.[0]?.split(" ").pop() ?? ""} ${p.year ?? ""}`.trim()).join("; ")})` : "";
      lines.push(o.kind === "heading" ? `${pad}- **${o.text}**` : `${pad}- ${o.text}${cite}`);
    }
    o.children.forEach((c) => walk(c, depth + 1));
  };
  walk(root, 0);
  return lines.join("\n");
}
