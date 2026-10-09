// outline: artifact graph — a tree rooted at the thesis (the selected argument).

export type NodeKind = "thesis" | "aspect" | "point" | "counterargument" | "evidence" | "goal";

export interface OutlineNode {
  id: string;
  kind: NodeKind;
  text: string;
  children: OutlineNode[];
}

export type Outline = OutlineNode;

export interface AspectPoints {
  aspect: string;
  points: string[];
}

let counter = 0;
export function newId(prefix = "n"): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}_${counter.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function node(kind: NodeKind, text: string, children: OutlineNode[] = []): OutlineNode {
  return { id: newId(), kind, text, children };
}

/** P1 [tool compose]: argument + selected aspects + selected discussion points -> outline_1 */
export function composeOutline(argument: string, selected: AspectPoints[]): Outline {
  return node(
    "thesis",
    argument.trim(),
    selected.map((a) => node("aspect", a.aspect, a.points.map((p) => node("point", p)))),
  );
}

export function cloneOutline(o: Outline): Outline {
  return structuredClone(o);
}

export function findNode(o: Outline, id: string): OutlineNode | null {
  if (o.id === id) return o;
  for (const c of o.children) {
    const f = findNode(c, id);
    if (f) return f;
  }
  return null;
}

export function findParent(o: Outline, id: string): OutlineNode | null {
  for (const c of o.children) {
    if (c.id === id) return o;
    const f = findParent(c, id);
    if (f) return f;
  }
  return null;
}

export function pathTo(o: Outline, id: string): OutlineNode[] {
  if (o.id === id) return [o];
  for (const c of o.children) {
    const p = pathTo(c, id);
    if (p.length) return [o, ...p];
  }
  return [];
}

export interface FlatNode {
  node: OutlineNode;
  depth: number;
}

/** pre-order traversal; this order is also the order of draft blocks */
export function flatten(o: Outline, depth = 0, out: FlatNode[] = []): FlatNode[] {
  out.push({ node: o, depth });
  for (const c of o.children) flatten(c, depth + 1, out);
  return out;
}

export function outlineToText(o: Outline): string {
  return flatten(o)
    .map(({ node: n, depth }) => `${"  ".repeat(depth)}- [${n.kind}] ${n.text}`)
    .join("\n");
}

function mapTree(o: Outline, fn: (n: OutlineNode) => OutlineNode): Outline {
  const mapped = fn({ ...o, children: o.children.map((c) => mapTree(c, fn)) });
  return mapped;
}

export function updateNodeText(o: Outline, id: string, text: string): Outline {
  return mapTree(o, (n) => (n.id === id ? { ...n, text } : n));
}

export function addChildren(
  o: Outline,
  parentId: string,
  kind: NodeKind,
  texts: string[],
): { outline: Outline; ids: string[] } {
  const created = texts.map((t) => node(kind, t.trim()));
  const outline = mapTree(o, (n) => (n.id === parentId ? { ...n, children: [...n.children, ...created] } : n));
  return { outline, ids: created.map((c) => c.id) };
}

export function deleteNode(o: Outline, id: string): Outline {
  if (o.id === id) return o; // the root cannot be deleted
  return mapTree(o, (n) => ({ ...n, children: n.children.filter((c) => c.id !== id) }));
}

export function moveNode(o: Outline, id: string, dir: -1 | 1): Outline {
  return mapTree(o, (n) => {
    const i = n.children.findIndex((c) => c.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= n.children.length) return n;
    const children = [...n.children];
    [children[i], children[j]] = [children[j], children[i]];
    return { ...n, children };
  });
}

/** P2 [tool compose]: text_2 + user_goal_1 -> outline_2. The goal becomes a top-level node under the thesis. */
export function addGoalNode(o: Outline, goal: string): Outline {
  return addChildren(o, o.id, "goal", [goal]).outline;
}

/** P10 [tool extract]: outline_8 + parent_focus_1 -> dependent_nodes_1* (all descendants of the edited node) */
export function descendants(o: Outline, id: string): OutlineNode[] {
  const n = findNode(o, id);
  if (!n) return [];
  return flatten(n).slice(1).map((f) => f.node);
}
