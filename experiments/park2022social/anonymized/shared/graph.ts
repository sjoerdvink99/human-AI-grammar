// Deterministic [tool] steps on artifact graphs: compose (r7, r14, r20, r27, r32),
// select (r22) and the layout half of translate (r8, r15, r21, r28, r33).
import type { BranchTree, NodeKind, NodeSelection, TreeNode } from './types.ts';

let counter = 0;
export function newId(prefix = 'n'): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function makeNode(text: string, kind: NodeKind, children: TreeNode[] = [], fresh = false): TreeNode {
  return { id: newId(), text, kind, children, ...(fresh ? { fresh } : {}) };
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * r7* / r27* — compose one tree per branch from branches, ideas per branch and details per idea.
 * Details are matched to ideas by their echoed parent text, falling back to position.
 */
export function composeTrees(
  branches: string[],
  ideas: string[][],
  details: { idea: string; items: string[] }[][],
): BranchTree[] {
  return branches.map((branch, b) => {
    const groups = details[b] ?? [];
    const ideaNodes = (ideas[b] ?? []).map((idea, i) => {
      const match = groups.find((g) => norm(g.idea) === norm(idea)) ?? groups[i];
      return makeNode(idea, 'idea', (match?.items ?? []).map((d) => makeNode(d, 'detail')));
    });
    return { root: makeNode(branch, 'branch', ideaNodes) };
  });
}

export function findPath(root: TreeNode, id: string): TreeNode[] | null {
  if (root.id === id) return [root];
  for (const c of root.children) {
    const p = findPath(c, id);
    if (p) return [root, ...p];
  }
  return null;
}

/** r10 / r16 — selection of a node inside tree `treeIndex`. */
export function selectNode(trees: BranchTree[], treeIndex: number, nodeId: string): NodeSelection | null {
  const tree = trees[treeIndex];
  if (!tree) return null;
  const path = findPath(tree.root, nodeId);
  if (!path) return null;
  return { treeIndex, nodeId, text: path[path.length - 1].text, path: path.map((n) => n.text) };
}

function clearFresh(node: TreeNode): TreeNode {
  const { fresh: _f, ...rest } = node;
  return { ...rest, children: node.children.map(clearFresh) };
}

function mapNode(node: TreeNode, id: string, fn: (n: TreeNode) => TreeNode): TreeNode {
  if (node.id === id) return fn(node);
  return { ...node, children: node.children.map((c) => mapNode(c, id, fn)) };
}

/** r14 — attach generated children (r13*) under the selected node of r9. */
export function attachChildren(tree: TreeNode, nodeId: string, texts: string[], kind: NodeKind = 'expansion'): TreeNode {
  return mapNode(clearFresh(tree), nodeId, (n) => ({
    ...n,
    children: [...n.children, ...texts.map((t) => makeNode(t, kind, [], true))],
  }));
}

/** r20 — attach the user's idea (r17) under the selected node with its elaborations (r19*). */
export function attachUserIdea(tree: TreeNode, nodeId: string, userIdea: string, elaborations: string[]): TreeNode {
  const userNode = makeNode(
    userIdea.trim(),
    'user',
    elaborations.map((t) => makeNode(t, 'elaboration', [], true)),
    true,
  );
  return mapNode(clearFresh(tree), nodeId, (n) => ({ ...n, children: [...n.children, userNode] }));
}

/** r32* — one tree per variant: the node's existing children are replaced by the variant's items. */
export function composeVariantTrees(
  tree: TreeNode,
  nodeId: string,
  variants: { label: string; items: string[] }[],
): { label: string; root: TreeNode }[] {
  return variants.map((v) => ({
    label: v.label,
    root: mapNode(clearFresh(tree), nodeId, (n) => ({
      ...n,
      children: v.items.map((t) => makeNode(t, 'variant', [], true)),
    })),
  }));
}

export function countNodes(node: TreeNode): number {
  return 1 + node.children.reduce((s, c) => s + countNodes(c), 0);
}

/**
 * r22* — [tool select]: the branches that are least developed in the current map (fewest nodes),
 * ties broken by original order. These get alternative takes in process 4.
 */
export function selectBranchesForAlternatives(branches: string[], trees: BranchTree[], max = 3): string[] {
  return branches
    .map((b, i) => ({ b, i, size: trees[i] ? countNodes(trees[i].root) : 0 }))
    .sort((x, y) => x.size - y.size || x.i - y.i)
    .slice(0, Math.min(max, branches.length))
    .sort((x, y) => x.i - y.i)
    .map((x) => x.b);
}

// ---------- layout (first half of [tool translate]) ----------

export interface LaidOutNode {
  node: TreeNode;
  x: number;
  y: number;
  width: number;
  height: number;
  lines: string[];
  depth: number;
  treeIndex: number; // -1 for the topic root
}
export interface Layout {
  nodes: LaidOutNode[];
  links: { from: LaidOutNode; to: LaidOutNode }[];
  width: number;
  height: number;
}

export function wrap(text: string, maxChars: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if ((cur + ' ' + w).trim().length > maxChars && cur) {
      lines.push(cur);
      cur = w;
    } else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

export interface LayoutOptions {
  colWidth?: number;
  nodeWidth?: number;
  lineHeight?: number;
  gap?: number;
  maxChars?: number;
}

/** Left-to-right tidy tree; every leaf takes its own vertical slot, parents are centred. */
export function layoutTree(root: TreeNode, treeIndexOf: (n: TreeNode, depth: number, parentIndex: number) => number, opts: LayoutOptions = {}): Layout {
  const { colWidth = 240, nodeWidth = 200, lineHeight = 15, gap = 10, maxChars = 30 } = opts;
  const nodes: LaidOutNode[] = [];
  const links: Layout['links'] = [];
  let cursorY = 0;

  function place(node: TreeNode, depth: number, parentTree: number): LaidOutNode {
    const lines = wrap(node.text, maxChars);
    const height = lines.length * lineHeight + 12;
    const treeIndex = treeIndexOf(node, depth, parentTree);
    const children = node.children.map((c) => place(c, depth + 1, treeIndex));
    let y: number;
    if (children.length === 0) {
      y = cursorY + height / 2;
      cursorY += height + gap;
    } else {
      y = (children[0].y + children[children.length - 1].y) / 2;
    }
    const laid: LaidOutNode = { node, x: depth * colWidth, y, width: nodeWidth, height, lines, depth, treeIndex };
    nodes.push(laid);
    for (const c of children) links.push({ from: laid, to: c });
    return laid;
  }
  place(root, 0, -1);
  const width = Math.max(...nodes.map((n) => n.x + n.width));
  return { nodes, links, width, height: Math.max(cursorY - gap, 0) };
}

/** Layout of the whole map (r8): a topic root whose children are the branch trees. */
export function layoutMap(topic: string, trees: BranchTree[], opts?: LayoutOptions): Layout {
  const root: TreeNode = { id: '__topic', text: topic, kind: 'topic', children: trees.map((t) => t.root) };
  const rootIndex = new Map(trees.map((t, i) => [t.root.id, i]));
  return layoutTree(
    root,
    (n, depth, parent) => (depth === 0 ? -1 : depth === 1 ? (rootIndex.get(n.id) ?? -1) : parent),
    opts,
  );
}
