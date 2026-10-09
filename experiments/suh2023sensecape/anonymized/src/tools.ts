/**
 * Deterministic [tool …] steps of the design. Pure functions over the graph types so they can be
 * unit-tested; the store wires them to the UI.
 */
import type { Canvas, CEdge, CNode, HNode, Level, NodeKind, XY } from './types';
import { LEVELS } from './types';

let counter = 0;
export const uid = (p = 'n') => `${p}_${Date.now().toString(36)}_${(counter++).toString(36)}`;

export const NODE_W = 280;
const GAP_Y = 60;

export function emptyCanvas(title: string, id = uid('c')): Canvas {
  return { id, title, nodes: [], edges: [], positions: {}, detail: 3 };
}

/** P1 [tool modify]: add the human-specified text r2 as a node of r1 */
export function addTextNode(c: Canvas, text: string, kind: NodeKind = 'prompt', at?: XY): { canvas: Canvas; id: string } {
  const id = uid();
  const pos = at ?? freeSpot(c);
  return {
    id,
    canvas: {
      ...c,
      nodes: [...c.nodes, { id, kind, text, origin: 'human' }],
      positions: { ...c.positions, [id]: pos },
    },
  };
}

function freeSpot(c: Canvas): XY {
  const xs = Object.values(c.positions);
  if (!xs.length) return { x: 0, y: 0 };
  const maxX = Math.max(...xs.map((p) => p.x));
  const minY = Math.min(...xs.map((p) => p.y));
  return { x: maxX + NODE_W + 80, y: minY };
}

/**
 * Placement of n children under a parent, spread horizontally as one row. The row is pushed
 * down until it does not overlap any existing node (using estimated node heights).
 */
export function childPositions(c: Canvas, parentId: string, n: number, newHeight = 140): XY[] {
  const p = c.positions[parentId] ?? { x: 0, y: 0 };
  const parentNode = c.nodes.find((x) => x.id === parentId);
  let y = p.y + estimateHeight(parentNode) + GAP_Y;
  const span = (n - 1) * (NODE_W + 30);
  const x0 = p.x - span / 2;
  const rects = c.nodes
    .filter((nd) => c.positions[nd.id])
    .map((nd) => ({ ...c.positions[nd.id], h: estimateHeight(nd) }));
  const rowX1 = x0 - 15;
  const rowX2 = x0 + span + NODE_W + 15;
  for (let guard = 0; guard < 200; guard++) {
    const hit = rects.find((r) => r.x < rowX2 && r.x + NODE_W > rowX1 && r.y < y + newHeight && r.y + r.h > y);
    if (!hit) break;
    y = hit.y + hit.h + 30;
  }
  return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (NODE_W + 30), y }));
}

/** Rough rendered height of a node card (used only for automatic placement). */
export function estimateHeight(node?: Pick<CNode, 'text' | 'kind' | 'status'>): number {
  if (!node) return 100;
  if (node.status) return 80;
  const lines = node.text.split('\n').reduce((acc, l) => acc + Math.max(1, Math.ceil(l.length / 40)), 0);
  const extra = node.kind === 'response' ? 30 : 0;
  return Math.min(430, 50 + lines * 19 + extra);
}

/**
 * [tool modify] used by P2, P3, P4, P5, P11, P15: attach generated nodes to a parent node.
 * Nodes start as `pending` placeholders so the generative step is visible while it runs.
 */
export function addChildNodes(
  c: Canvas,
  parentId: string,
  children: Omit<CNode, 'id'>[],
  edgeLabel?: string,
): { canvas: Canvas; ids: string[] } {
  const ids = children.map(() => uid());
  const pos = childPositions(c, parentId, children.length);
  const positions = { ...c.positions };
  ids.forEach((id, i) => (positions[id] = pos[i]));
  return {
    ids,
    canvas: {
      ...c,
      nodes: [...c.nodes, ...children.map((ch, i) => ({ ...ch, id: ids[i] }))],
      edges: [...c.edges, ...ids.map((id) => ({ id: uid('e'), source: parentId, target: id, label: edgeLabel }))],
      positions,
    },
  };
}

/** Move a node down until it no longer overlaps others (after generated text made it taller). */
export function settleNode(c: Canvas, id: string): Canvas {
  const me = c.nodes.find((n) => n.id === id);
  const pos = c.positions[id];
  if (!me || !pos) return c;
  const h = estimateHeight(me);
  let y = pos.y;
  const others = c.nodes.filter((n) => n.id !== id && c.positions[n.id]);
  for (let guard = 0; guard < 200; guard++) {
    const hit = others.find((o) => {
      const p = c.positions[o.id];
      return p.x < pos.x + NODE_W && p.x + NODE_W > pos.x && p.y < y + h && p.y + estimateHeight(o) > y;
    });
    if (!hit) break;
    // only push down when the other node sits at or above us; otherwise move us to the right
    const hp = c.positions[hit.id];
    if (hp.y <= y) y = hp.y + estimateHeight(hit) + 30;
    else return settleNode({ ...c, positions: { ...c.positions, [id]: { x: hp.x + NODE_W + 30, y } } }, id);
  }
  return y === pos.y ? c : { ...c, positions: { ...c.positions, [id]: { x: pos.x, y } } };
}

export function updateNode(c: Canvas, id: string, patch: Partial<CNode>): Canvas {
  return { ...c, nodes: c.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)) };
}

/** Replace one placeholder with several nodes (list outputs r11*, r14*, r38*). */
export function expandPlaceholder(c: Canvas, placeholderId: string, kind: NodeKind, items: string[], origin: CNode['origin']): Canvas {
  const edge = c.edges.find((e) => e.target === placeholderId);
  const parentId = edge?.source;
  let next: Canvas = {
    ...c,
    nodes: c.nodes.filter((n) => n.id !== placeholderId),
    edges: c.edges.filter((e) => e.target !== placeholderId),
    positions: Object.fromEntries(Object.entries(c.positions).filter(([k]) => k !== placeholderId)),
  };
  if (!parentId) return next;
  next = addChildNodes(next, parentId, items.map((text) => ({ kind, text, origin })), edge?.label).canvas;
  return next;
}

/** P2 [tool extract]: the prompt r4 is the text of the selected node */
export function extractPrompt(c: Canvas, nodeId: string): string {
  return c.nodes.find((n) => n.id === nodeId)?.text.trim() ?? '';
}

/** Ancestor texts of a node, oldest first (context for model prompts; part of r1 in the state). */
export function ancestorContext(c: Canvas, nodeId: string, max = 4): string[] {
  const out: string[] = [];
  let cur = c.edges.find((e) => e.target === nodeId)?.source;
  const seen = new Set<string>([nodeId]);
  while (cur && !seen.has(cur) && out.length < max) {
    seen.add(cur);
    const n = c.nodes.find((x) => x.id === cur);
    if (n && n.text && !n.status) out.unshift(n.text);
    cur = c.edges.find((e) => e.target === cur)?.source;
  }
  return out;
}

/** P8 [tool select]: map the numeric detail r21 to a level r22 */
export function levelFromNumber(n: number): Level {
  const i = Math.max(0, Math.min(LEVELS.length - 1, Math.round(n)));
  return LEVELS[i];
}

/** P8/P9 [tool extract]: the text r23 of an answer at a level */
export function textAtLevel(node: CNode, level: Level): string {
  const L = node.levels;
  if (!L || level === 'full') return node.text;
  if (level === 'summary') return L.summary;
  if (level === 'points') return L.points.map((p) => `• ${p}`).join('\n');
  return L.keywords.join(' · ');
}

/** Effective level of a node: per-node override (r24, P9) wins over the canvas slider (r21, P8). */
export function effectiveLevel(node: CNode, canvas: Canvas): Level {
  return node.levelOverride ?? levelFromNumber(canvas.detail);
}

/** P10 [tool extract] + [tool modify]: a highlighted span r25 becomes a concept node r26 */
export function addConceptNode(c: Canvas, sourceId: string, span: string): { canvas: Canvas; id: string } {
  const text = span.trim().replace(/\s+/g, ' ');
  const src = c.positions[sourceId] ?? { x: 0, y: 0 };
  const existing = c.edges.filter((e) => e.source === sourceId && c.nodes.find((n) => n.id === e.target)?.kind === 'concept').length;
  const id = uid();
  return {
    id,
    canvas: {
      ...c,
      nodes: [...c.nodes, { id, kind: 'concept', text, origin: 'extract' }],
      edges: [...c.edges, { id: uid('e'), source: sourceId, target: id, label: 'concept' }],
      positions: { ...c.positions, [id]: { x: src.x + NODE_W + 70, y: src.y + existing * 90 } },
    },
  };
}

/** P13 human modify: delete nodes and their edges */
export function deleteNodes(c: Canvas, ids: string[]): Canvas {
  const del = new Set(ids);
  return {
    ...c,
    nodes: c.nodes.filter((n) => !del.has(n.id)),
    edges: c.edges.filter((e) => !del.has(e.source) && !del.has(e.target)),
    positions: Object.fromEntries(Object.entries(c.positions).filter(([k]) => !del.has(k))),
  };
}

export function connect(c: Canvas, source: string, target: string): Canvas {
  if (source === target || c.edges.some((e) => e.source === source && e.target === target)) return c;
  return { ...c, edges: [...c.edges, { id: uid('e'), source, target }] };
}

/** P14 [tool extract]: all node texts r31* */
export function allTexts(c: Canvas): string[] {
  return c.nodes.filter((n) => !n.status && n.text).map((n) => n.text);
}

/** P21 [tool extract]: the subgraph r53 spanned by the selected node ids r52 */
export function extractSubgraph(c: Canvas, ids: string[]): { nodes: CNode[]; edges: CEdge[]; positions: Record<string, XY> } {
  const set = new Set(ids);
  return {
    nodes: c.nodes.filter((n) => set.has(n.id) && !n.status),
    edges: c.edges.filter((e) => set.has(e.source) && set.has(e.target)),
    positions: Object.fromEntries(Object.entries(c.positions).filter(([k]) => set.has(k))),
  };
}

/** P21 [tool compose]: place a copy of subgraph r53 into canvas r36 at the drop point r54 */
export function composeSubgraph(target: Canvas, sub: ReturnType<typeof extractSubgraph>, at: XY): Canvas {
  if (!sub.nodes.length) return target;
  const pts = Object.values(sub.positions);
  const minX = Math.min(...pts.map((p) => p.x));
  const minY = Math.min(...pts.map((p) => p.y));
  const map = new Map(sub.nodes.map((n) => [n.id, uid()]));
  const positions = { ...target.positions };
  for (const n of sub.nodes) {
    const p = sub.positions[n.id] ?? { x: minX, y: minY };
    positions[map.get(n.id)!] = { x: at.x + p.x - minX, y: at.y + p.y - minY };
  }
  return {
    ...target,
    nodes: [...target.nodes, ...sub.nodes.map((n) => ({ ...n, id: map.get(n.id)!, childCanvasId: undefined, origin: 'copy' as const }))],
    edges: [...target.edges, ...sub.edges.map((e) => ({ ...e, id: uid('e'), source: map.get(e.source)!, target: map.get(e.target)! }))],
    positions,
  };
}

/* ---------- r33 hierarchy tools ---------- */

export function descendants(h: HNode[], id: string): string[] {
  const out: string[] = [];
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const n of h) if (n.parentId === cur) {
      out.push(n.id);
      stack.push(n.id);
    }
  }
  return out;
}

/** P16/P15: add a child canvas under parentId */
export function addChildCanvas(h: HNode[], parentId: string | null, id: string): HNode[] {
  return [...h, { id, parentId }];
}

/** P17: insert a new canvas as the parent of `childId` (between it and its old parent) */
export function insertParent(h: HNode[], childId: string, newId: string): HNode[] {
  const old = h.find((n) => n.id === childId)?.parentId ?? null;
  return [...h.map((n) => (n.id === childId ? { ...n, parentId: newId } : n)), { id: newId, parentId: old }];
}

/** P19: a new top level that becomes the parent of every current root */
export function wrapRoots(h: HNode[], newId: string): HNode[] {
  return [...h.map((n) => (n.parentId === null ? { ...n, parentId: newId } : n)), { id: newId, parentId: null }];
}

/** P22: remove a canvas and its subtree; returns removed ids */
export function removeCanvas(h: HNode[], id: string): { hierarchy: HNode[]; removed: string[] } {
  const removed = [id, ...descendants(h, id)];
  const set = new Set(removed);
  return { hierarchy: h.filter((n) => !set.has(n.id)), removed };
}
