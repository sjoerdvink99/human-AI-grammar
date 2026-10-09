// `[tool_1 compose]` / `[tool_1 modify]` / `[tool_1 extract]` over `history: artifact graph`.
import type { History, HistoryEdge, HistoryNode, NodeKind, Operation, Rendering, SemanticDimension } from './types';

export const NODE_W = 240;
const GAP_X = 320;
const GAP_Y = 300;

export const emptyHistory = (): History => ({ nodes: [], edges: [] });

export const uid = () => Math.random().toString(36).slice(2, 10);

export function getNode(h: History, id: string): HistoryNode | undefined {
  return h.nodes.find((n) => n.id === id);
}

/** `[tool_1 extract]`: the code of a selected node. */
export function nodeCode(n: HistoryNode): string {
  return n.versions[n.current].code;
}

export function nodeRendering(n: HistoryNode): Rendering {
  return n.versions[n.current].rendering;
}

function placeNode(h: History, parents: string[]): { x: number; y: number } {
  const ps = parents.map((p) => getNode(h, p)).filter(Boolean) as HistoryNode[];
  if (ps.length === 0) {
    const maxY = h.nodes.length ? Math.max(...h.nodes.map((n) => n.position.y)) : -GAP_Y;
    return { x: 0, y: maxY + GAP_Y };
  }
  const x = Math.max(...ps.map((p) => p.position.x)) + GAP_X;
  let y = ps.reduce((s, p) => s + p.position.y, 0) / ps.length;
  // avoid overlap with nodes already in that column
  const taken = h.nodes.filter((n) => Math.abs(n.position.x - x) < NODE_W).map((n) => n.position.y);
  while (taken.some((t) => Math.abs(t - y) < GAP_Y - 20)) y += GAP_Y;
  return { x, y };
}

export interface ComposeInput {
  kind: NodeKind;
  title: string;
  code: string;
  rendering: Rendering;
  parents: string[];
  operation?: Operation;
  prompt?: string;
  semanticMap?: SemanticDimension[];
  /** For 'duplicate': place as sibling of this node's parents. */
  siblingOf?: string;
}

/** `[tool_1 compose]`: add a new version node (and its operator edges) to the history. */
export function composeNode(h: History, input: ComposeInput & { id?: string }): { history: History; id: string } {
  const id = input.id ?? uid();
  let placeParents = input.parents;
  if (input.siblingOf) {
    const parentEdges = h.edges.filter((e) => e.target === input.siblingOf).map((e) => e.source);
    placeParents = parentEdges;
  }
  let position = placeNode(h, placeParents);
  if (input.siblingOf && placeParents.length === 0) {
    const s = getNode(h, input.siblingOf)!;
    position = { x: s.position.x, y: Math.max(...h.nodes.map((n) => n.position.y)) + GAP_Y };
  }
  const node: HistoryNode = {
    id,
    kind: input.kind,
    title: input.title,
    versions: [{ code: input.code, rendering: input.rendering, createdAt: Date.now() }],
    current: 0,
    prompt: input.prompt,
    semanticMap: input.semanticMap,
    position,
    createdAt: Date.now(),
  };
  const edges: HistoryEdge[] = input.operation
    ? input.parents.map((p) => ({ id: uid(), source: p, target: id, operation: input.operation!, label: input.prompt }))
    : [];
  return { history: { nodes: [...h.nodes, node], edges: [...h.edges, ...edges] }, id };
}

/** In-place update of a node's current version (loops in P5, P7, P9). */
export function updateCurrent(h: History, id: string, code: string, rendering: Rendering): History {
  return {
    ...h,
    nodes: h.nodes.map((n) =>
      n.id !== id ? n : { ...n, versions: n.versions.map((v, i) => (i === n.current ? { ...v, code, rendering } : v)) },
    ),
  };
}

/** `[tool_1 modify]` in P14: the regenerated output becomes the node's current version; earlier versions are kept. */
export function addVersion(h: History, id: string, code: string, rendering: Rendering): History {
  return {
    ...h,
    nodes: h.nodes.map((n) =>
      n.id !== id ? n : { ...n, versions: [...n.versions, { code, rendering, createdAt: Date.now() }], current: n.versions.length },
    ),
  };
}

export function setCurrentVersion(h: History, id: string, current: number): History {
  return { ...h, nodes: h.nodes.map((n) => (n.id === id ? { ...n, current } : n)) };
}

export function moveNode(h: History, id: string, position: { x: number; y: number }): History {
  return { ...h, nodes: h.nodes.map((n) => (n.id === id ? { ...n, position } : n)) };
}

export function descendants(h: History, id: string): Set<string> {
  const out = new Set<string>([id]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of h.edges) {
      if (out.has(e.source) && !out.has(e.target)) {
        out.add(e.target);
        changed = true;
      }
    }
  }
  return out;
}

/** `[tool_1 modify]` in P15: remove the selected node and everything derived from it. */
export function deleteNode(h: History, id: string): History {
  const gone = descendants(h, id);
  return {
    nodes: h.nodes.filter((n) => !gone.has(n.id)),
    edges: h.edges.filter((e) => !gone.has(e.source) && !gone.has(e.target)),
  };
}

/** The operator prompts on the path from a root to this node (history given to the model as context). */
export function lineage(h: History, id: string): string[] {
  const out: string[] = [];
  let cur: string | undefined = id;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    const e = h.edges.find((x) => x.target === cur);
    if (!e) break;
    out.unshift(`${e.operation}${e.label ? `: ${e.label}` : ''}`);
    cur = e.source;
  }
  return out;
}
