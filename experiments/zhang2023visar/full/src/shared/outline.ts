// Deterministic (tool) operations on outline: artifact graph.
import type { DiscussionPoint, DraftRequestItem, EvidenceType, NodeKind, Outline, OutlineNode } from "./types";

let counter = 0;
export function newId(): string {
  counter += 1;
  return `n${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export function emptyOutline(): Outline {
  return { nodes: {}, roots: [] };
}

function clone(o: Outline): Outline {
  const nodes: Record<string, OutlineNode> = {};
  for (const [k, n] of Object.entries(o.nodes)) nodes[k] = { ...n, children: [...n.children] };
  return { nodes, roots: [...o.roots] };
}

/** Add a node under parentId (or as a root). Returns the new outline and the node id. */
export function addNode(
  o: Outline,
  text: string,
  kind: NodeKind,
  parentId: string | null,
  extra: { evidenceType?: EvidenceType; id?: string } = {},
): { outline: Outline; id: string } {
  const out = clone(o);
  const id = extra.id ?? newId();
  out.nodes[id] = { id, text, kind, parentId, children: [], evidenceType: extra.evidenceType };
  if (parentId && out.nodes[parentId]) out.nodes[parentId].children.push(id);
  else {
    out.nodes[id].parentId = null;
    out.roots.push(id);
  }
  return { outline: out, id };
}

export function updateNodeText(o: Outline, id: string, text: string): Outline {
  if (!o.nodes[id]) return o;
  const out = clone(o);
  out.nodes[id].text = text;
  return out;
}

/** Remove a node and all its descendants. */
export function removeNode(o: Outline, id: string): Outline {
  if (!o.nodes[id]) return o;
  const out = clone(o);
  const doomed = [id, ...descendants(o, id).map((d) => d.id)];
  const parentId = out.nodes[id].parentId;
  if (parentId && out.nodes[parentId]) out.nodes[parentId].children = out.nodes[parentId].children.filter((c) => c !== id);
  out.roots = out.roots.filter((r) => r !== id);
  for (const d of doomed) delete out.nodes[d];
  return out;
}

export function isAncestor(o: Outline, ancestorId: string, id: string): boolean {
  let cur = o.nodes[id]?.parentId ?? null;
  while (cur) {
    if (cur === ancestorId) return true;
    cur = o.nodes[cur]?.parentId ?? null;
  }
  return false;
}

/** Connect a node to a new parent (null = make it a root). Refuses cycles. */
export function reparent(o: Outline, id: string, newParentId: string | null): Outline {
  if (!o.nodes[id] || id === newParentId) return o;
  if (newParentId && (!o.nodes[newParentId] || isAncestor(o, id, newParentId))) return o;
  const out = clone(o);
  const old = out.nodes[id].parentId;
  if (old && out.nodes[old]) out.nodes[old].children = out.nodes[old].children.filter((c) => c !== id);
  else out.roots = out.roots.filter((r) => r !== id);
  out.nodes[id].parentId = newParentId;
  if (newParentId) out.nodes[newParentId].children.push(id);
  else out.roots.push(id);
  return out;
}

/** Move a node among its siblings by delta (-1 up, +1 down). */
export function moveSibling(o: Outline, id: string, delta: number): Outline {
  const n = o.nodes[id];
  if (!n) return o;
  const out = clone(o);
  const list = n.parentId ? out.nodes[n.parentId].children : out.roots;
  const i = list.indexOf(id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= list.length) return o;
  [list[i], list[j]] = [list[j], list[i]];
  return out;
}

/** Depth-first order of node ids: the order of components in the assembled draft. */
export function orderedIds(o: Outline): string[] {
  const res: string[] = [];
  const walk = (id: string) => {
    if (!o.nodes[id]) return;
    res.push(id);
    o.nodes[id].children.forEach(walk);
  };
  o.roots.forEach(walk);
  return res;
}

export function ancestors(o: Outline, id: string): OutlineNode[] {
  const res: OutlineNode[] = [];
  let cur = o.nodes[id]?.parentId ?? null;
  while (cur && o.nodes[cur]) {
    res.unshift(o.nodes[cur]);
    cur = o.nodes[cur].parentId;
  }
  return res;
}

export function depth(o: Outline, id: string): number {
  return ancestors(o, id).length;
}

/** [tool extract] dependent_nodes: all descendants of a node, depth-first. */
export function descendants(o: Outline, id: string): { id: string; text: string; depth: number }[] {
  const res: { id: string; text: string; depth: number }[] = [];
  const walk = (nid: string, d: number) => {
    for (const c of o.nodes[nid]?.children ?? []) {
      if (!o.nodes[c]) continue;
      res.push({ id: c, text: o.nodes[c].text, depth: d });
      walk(c, d + 1);
    }
  };
  walk(id, 1);
  return res;
}

/**
 * [tool compose] process 1: argument + selected aspects + selected discussion points -> outline.
 * The argument becomes a claim root; aspects become its children; points become aspect children.
 */
export function composeFromRecommendations(
  o: Outline,
  argument: string,
  selectedAspects: string[],
  selectedPoints: DiscussionPoint[],
): { outline: Outline; newIds: string[] } {
  const { outline: o1, id: rootId } = addNode(o, argument, "claim", null);
  const r = attachRecommendations(o1, rootId, selectedAspects, selectedPoints);
  return { outline: r.outline, newIds: [rootId, ...r.newIds] };
}

/** [tool compose] process 6: attach selected aspects and their points under an existing goal node. */
export function attachRecommendations(
  o: Outline,
  parentId: string,
  selectedAspects: string[],
  selectedPoints: DiscussionPoint[],
): { outline: Outline; newIds: string[] } {
  let out = o;
  const newIds: string[] = [];
  for (const aspect of selectedAspects) {
    const points = selectedPoints.filter((p) => p.aspect === aspect);
    const a = addNode(out, aspect, "aspect", parentId);
    out = a.outline;
    newIds.push(a.id);
    for (const p of points) {
      const pn = addNode(out, p.point, "point", a.id);
      out = pn.outline;
      newIds.push(pn.id);
    }
  }
  return { outline: out, newIds };
}

/** Key describing what a block was generated from; a block is stale when the key differs. */
export function sourceKey(n: OutlineNode): string {
  return `${n.kind}|${n.evidenceType ?? ""}|${n.text}`;
}

/** Build the component description sent to the draft generator (input to [tool compose] draft_prompts). */
export function draftRequestItem(o: Outline, id: string, dependency = false): DraftRequestItem {
  const n = o.nodes[id];
  return {
    nodeId: id,
    text: n.text,
    kind: n.kind,
    evidenceType: n.evidenceType,
    ancestors: ancestors(o, id).map((a) => ({ text: a.text, kind: a.kind })),
    dependency: dependency || undefined,
  };
}

/** Plain-text rendering of the outline, used as context in prompts. */
export function outlineToText(o: Outline): string {
  return orderedIds(o)
    .map((id) => `${"  ".repeat(depth(o, id))}- [${o.nodes[id].kind}] ${o.nodes[id].text}`)
    .join("\n");
}
