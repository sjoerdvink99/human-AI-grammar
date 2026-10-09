// r12 exploration graph and its deterministic tool steps.
import type { Graph, GraphNode, Visual } from '../../shared/types.ts';
import { uid } from '../util.ts';

/** P5 [tool compose]: (r1 prompt + r2* generations) -> r12 graph. Adds a prompt node with one image child per candidate. */
export function composeGraph(graph: Graph, prompt: string, generations: Visual[], now = Date.now()): Graph {
  const promptNode: GraphNode = { id: uid(), type: 'prompt', prompt, parentId: null, createdAt: now };
  const children: GraphNode[] = generations.map((image) => ({
    id: uid(),
    type: 'image',
    image,
    prompt,
    op: 'generate',
    parentId: promptNode.id,
    createdAt: now,
  }));
  return { nodes: [...graph.nodes, promptNode, ...children] };
}

/** P6 [tool extract]: selected node (r13) -> its prompt (r1) and image (r3). For a prompt node the image is its first child image. */
export function extractNode(graph: Graph, nodeId: string): { prompt: string; image: Visual | null } {
  const node = graph.nodes.find((n) => n.id === nodeId);
  if (!node) return { prompt: '', image: null };
  if (node.type === 'image') return { prompt: node.prompt, image: node.image };
  const firstChild = graph.nodes.find((n) => n.parentId === node.id && n.type === 'image');
  return { prompt: node.prompt, image: firstChild && firstChild.type === 'image' ? firstChild.image : null };
}

/** P6/P7 [tool expand]: attach new candidates (r14* / r17*) under the selected node; returns the new graph and new node ids. */
export function expandGraph(
  graph: Graph,
  parentId: string,
  prompt: string,
  op: string,
  images: Visual[],
  now = Date.now(),
): { graph: Graph; added: string[] } {
  const added: GraphNode[] = images.map((image) => ({
    id: uid(),
    type: 'image',
    image,
    prompt,
    op,
    parentId,
    createdAt: now,
  }));
  return { graph: { nodes: [...graph.nodes, ...added] }, added: added.map((n) => n.id) };
}

/** Prompts on the path from the root to the node (used as context for P7). */
export function lineage(graph: Graph, nodeId: string): string[] {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const out: string[] = [];
  let cur = byId.get(nodeId);
  while (cur) {
    if (out[0] !== cur.prompt) out.unshift(cur.prompt);
    cur = cur.parentId ? byId.get(cur.parentId) : undefined;
  }
  return out;
}

export interface Positioned {
  node: GraphNode;
  x: number;
  y: number;
}

/** Tidy left-to-right tree layout: depth -> column, leaves stacked -> rows. */
export function layoutGraph(graph: Graph, colW: number, rowH: number): { items: Positioned[]; width: number; height: number } {
  const children = new Map<string | null, GraphNode[]>();
  for (const n of graph.nodes) {
    const k = n.parentId && graph.nodes.some((m) => m.id === n.parentId) ? n.parentId : null;
    if (!children.has(k)) children.set(k, []);
    children.get(k)!.push(n);
  }
  const items: Positioned[] = [];
  let row = 0;
  let maxDepth = 0;
  const place = (n: GraphNode, depth: number): number => {
    maxDepth = Math.max(maxDepth, depth);
    const kids = children.get(n.id) ?? [];
    let y: number;
    if (!kids.length) {
      y = row++ * rowH;
    } else {
      const ys = kids.map((k) => place(k, depth + 1));
      y = (ys[0] + ys[ys.length - 1]) / 2;
    }
    items.push({ node: n, x: depth * colW, y });
    return y;
  };
  for (const r of children.get(null) ?? []) place(r, 0);
  return { items, width: (maxDepth + 1) * colW, height: Math.max(row, 1) * rowH };
}
