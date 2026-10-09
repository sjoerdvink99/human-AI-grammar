// Deterministic tools (tool_1, tool_2). Pure functions over the idea graph (r4).
import type {
  ChildrenRecord,
  ExpansionRecord,
  IdeaGraph,
  IdeaRecord,
  MapEdge,
  MapNode,
  NodeKind,
  NoteRecord,
  RelationType,
  Selection,
} from "./types";

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

export const ROOT_ID = "root";

/** Process 1, [tool_1 compose]: r3* (idea records) + r1 (topic) → r4 (graph). */
export function composeGraph(topic: string, ideas: IdeaRecord[]): IdeaGraph {
  const root: MapNode = { id: ROOT_ID, title: topic.trim().slice(0, 80), description: topic.trim(), kind: "root", origin: "human" };
  const nodes: MapNode[] = [root];
  const edges: MapEdge[] = [];
  const seen = new Set<string>();
  for (const idea of ideas) {
    const key = idea.title.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const id = newId("n");
    nodes.push({ id, title: idea.title.trim(), description: idea.description.trim(), kind: idea.kind, origin: "model" });
    edges.push({ id: newId("e"), source: ROOT_ID, target: id, relation: "branch" });
  }
  return { nodes, edges };
}

export function findNode(g: IdeaGraph, id: string | undefined): MapNode | undefined {
  return id ? g.nodes.find((n) => n.id === id) : undefined;
}

export function parentOf(g: IdeaGraph, id: string): MapNode | undefined {
  const e = g.edges.find((e) => e.target === id && !e.crossLink);
  return e ? findNode(g, e.source) : undefined;
}

export function childrenOf(g: IdeaGraph, id: string): MapNode[] {
  return g.edges.filter((e) => e.source === id && !e.crossLink).map((e) => findNode(g, e.target)!).filter(Boolean);
}

export function descendants(g: IdeaGraph, id: string): string[] {
  const out: string[] = [id];
  for (let i = 0; i < out.length; i++) {
    for (const c of childrenOf(g, out[i])) if (!out.includes(c.id)) out.push(c.id);
  }
  return out;
}

/** Text outline of the graph used inside composed prompts. */
export function graphOutline(g: IdeaGraph): string {
  const lines: string[] = [];
  const walk = (id: string, depth: number) => {
    const n = findNode(g, id);
    if (!n) return;
    lines.push(`${"  ".repeat(depth)}- [${n.id}] (${n.kind}) ${n.title}${n.description && n.kind !== "root" ? ` — ${n.description}` : ""}`);
    for (const c of childrenOf(g, id)) walk(c.id, depth + 1);
  };
  walk(ROOT_ID, 0);
  const cross = g.edges.filter((e) => e.crossLink);
  if (cross.length) {
    lines.push("Cross-links:");
    for (const e of cross) lines.push(`  [${e.source}] --${e.relation}--> [${e.target}]`);
  }
  return lines.join("\n");
}

function addChild(g: IdeaGraph, parentId: string, node: Omit<MapNode, "id">, relation: string, weight?: number): IdeaGraph {
  const id = newId("n");
  return {
    nodes: [...g.nodes, { ...node, id }],
    edges: [...g.edges, { id: newId("e"), source: parentId, target: id, relation, weight }],
  };
}

/** Process 2, [tool_1 modify]: r7 (expansion record) + r4 → r4. Validates ids against the graph. */
export function applyExpansion(g: IdeaGraph, x: ExpansionRecord): IdeaGraph {
  if (x.action === "link") {
    if (!findNode(g, x.sourceId) || !findNode(g, x.targetId) || x.sourceId === x.targetId) {
      throw new Error("Model proposed a link between unknown nodes.");
    }
    const dup = g.edges.some(
      (e) => (e.source === x.sourceId && e.target === x.targetId) || (e.source === x.targetId && e.target === x.sourceId),
    );
    if (dup) throw new Error("Model proposed a link that already exists.");
    return {
      ...g,
      edges: [...g.edges, { id: newId("e"), source: x.sourceId!, target: x.targetId!, relation: x.relation || "relates to", crossLink: true }],
    };
  }
  if (!x.title?.trim()) throw new Error("Model proposed a node without a title.");
  const parentId = findNode(g, x.parentId) ? x.parentId! : ROOT_ID;
  return addChild(
    g,
    parentId,
    { title: x.title.trim(), description: (x.description ?? "").trim(), kind: x.kind ?? "idea", origin: "model" },
    x.relation || "branch",
  );
}

/** Process 3, [tool_1 modify]: r9 (manual node record, kind r8) + r4 → r4. */
export function addManualNode(g: IdeaGraph, rec: { kind: NodeKind; title: string; description: string; parentId: string }): IdeaGraph {
  if (!rec.title.trim()) throw new Error("Title is required.");
  const parentId = findNode(g, rec.parentId) ? rec.parentId : ROOT_ID;
  return addChild(g, parentId, { title: rec.title.trim(), description: rec.description.trim(), kind: rec.kind, origin: "human" }, "branch");
}

/** Process 4, [tool_1 modify]: r13 (children record) + r4 → r4. */
export function applyChildren(g: IdeaGraph, rec: ChildrenRecord): IdeaGraph {
  if (!findNode(g, rec.parentId)) throw new Error("Selected node no longer exists.");
  const existing = new Set(childrenOf(g, rec.parentId).map((n) => n.title.toLowerCase()));
  let out = g;
  for (const c of rec.children) {
    if (existing.has(c.title.trim().toLowerCase())) continue;
    existing.add(c.title.trim().toLowerCase());
    out = addChild(out, rec.parentId, { title: c.title.trim(), description: c.description.trim(), kind: c.kind, origin: "model" }, "branch");
  }
  return out;
}

/** Process 5, [tool_2 evaluate]: r17* (two vectors) → r18 (cosine similarity, clamped to [0,1]). */
export function cosine(a: number[], b: number[]): number {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return Math.max(0, Math.min(1, dot / Math.sqrt(na * nb)));
}

/** Process 5, [tool_1 modify]: r16 + r15 + r14 + r18 + r4 → r4. */
export function attachScoredNode(
  g: IdeaGraph,
  sel: Selection,
  relation: RelationType,
  rec: { title: string; description: string },
  score: number,
): IdeaGraph {
  const parentId = sel.nodeIds[0];
  if (!findNode(g, parentId)) throw new Error("Selected node no longer exists.");
  const kind: NodeKind = relation === "contradicts" ? "counterpoint" : relation === "example-of" ? "example" : "idea";
  return addChild(g, parentId, { title: rec.title.trim(), description: rec.description.trim(), kind, origin: "human", score }, relation, score);
}

/** Process 7, [tool_1 extract]: r21 (selection) + r4 → r22 (induced subgraph). */
export function extractSubgraph(g: IdeaGraph, sel: Selection): IdeaGraph {
  const ids = new Set(sel.nodeIds);
  return {
    nodes: g.nodes.filter((n) => ids.has(n.id)),
    edges: g.edges.filter((e) => ids.has(e.source) && ids.has(e.target)),
  };
}

/** Process 8, [tool_1 extract]: r24 (selection) + r4 → r25 (note record). */
export function extractNodeRecord(g: IdeaGraph, sel: Selection): NoteRecord {
  const n = findNode(g, sel.nodeIds[0]);
  if (!n) throw new Error("Select a node first.");
  const neighbors = g.edges
    .filter((e) => e.source === n.id || e.target === n.id)
    .map((e) => {
      const other = findNode(g, e.source === n.id ? e.target : e.source);
      return other ? `${e.source === n.id ? "→" : "←"} ${e.relation}: ${other.title}` : "";
    })
    .filter(Boolean);
  return {
    id: newId("note"),
    nodeId: n.id,
    title: n.title,
    kind: n.kind,
    description: n.description,
    parentTitle: parentOf(g, n.id)?.title,
    neighbors,
    text: "",
    updatedAt: new Date().toISOString(),
  };
}
