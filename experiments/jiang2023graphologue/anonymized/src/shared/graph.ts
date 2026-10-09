import { entityLabels } from "./extract";
import type { EntityRecord, ExtractedParagraph, Graph, GraphEdge, GraphNode, RelationRecord } from "./types";
import type { FilterMode } from "./defaults";

/** Tool translate: r5* + r6* + r7* -> r8*, one diagram per paragraph. */
export function buildParagraphGraphs(extracted: ExtractedParagraph[], keyPrefix = "p"): Graph[] {
  const global = entityLabels(extracted);
  return extracted.map((p, i) => {
    // Prefer how this paragraph names an entity; fall back to the response-wide label (endpoints defined elsewhere).
    const labels = new Map(global);
    for (const [id, label] of entityLabels([p])) labels.set(id, label);
    return buildGraph(p.entities, p.relations, labels, i, `${keyPrefix}${i}`);
  });
}

export function buildGraph(
  entities: EntityRecord[],
  relations: RelationRecord[],
  labels: Map<string, string>,
  paragraph: number,
  key: string,
): Graph {
  const nodes = new Map<string, GraphNode>();
  const add = (id: string) => {
    if (!nodes.has(id)) nodes.set(id, { id, label: labels.get(id) ?? `$${id}`, paragraphs: [paragraph] });
  };
  entities.forEach((e) => add(e.id));
  const edges: GraphEdge[] = [];
  for (const r of relations) {
    add(r.source);
    add(r.target);
    edges.push({ id: r.id, source: r.source, target: r.target, label: r.label });
  }
  return { key, paragraph, nodes: [...nodes.values()], edges };
}

export type MergeKey = "id" | "label";

/** Tool compose (processes 16, 18): r8* (or a subset r62*) -> one merged diagram r58. */
export function mergeGraphs(graphs: Graph[], by: MergeKey = "id"): Graph {
  const nodes = new Map<string, GraphNode>();
  const idToKey = new Map<string, string>();
  for (const g of graphs) {
    for (const n of g.nodes) {
      const k = by === "id" ? n.id : n.label.trim().toLowerCase();
      idToKey.set(`${g.key}:${n.id}`, k);
      const cur = nodes.get(k);
      if (cur) {
        for (const p of n.paragraphs) if (!cur.paragraphs.includes(p)) cur.paragraphs.push(p);
      } else nodes.set(k, { id: k, label: n.label, paragraphs: [...n.paragraphs] });
    }
  }
  const edges = new Map<string, GraphEdge>();
  for (const g of graphs) {
    for (const e of g.edges) {
      const s = idToKey.get(`${g.key}:${e.source}`)!;
      const t = idToKey.get(`${g.key}:${e.target}`)!;
      const k = `${s}|${e.label.toLowerCase()}|${t}`;
      if (!edges.has(k)) edges.set(k, { id: `${g.key}:${e.id}`, source: s, target: t, label: e.label });
    }
  }
  return { key: "merged", nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** Tool select (process 10): r41 filter -> r42* chosen entity records; tool translate -> r43* diagrams. */
export function filterEntities(extracted: ExtractedParagraph[], mode: FilterMode): EntityRecord[] {
  const all = extracted.flatMap((p) => p.entities);
  if (mode === "all") return all;
  if (mode === "connected") {
    const linked = new Set<string>();
    extracted.forEach((p, i) => {
      for (const r of p.relations) {
        linked.add(`${i}:${r.source}`);
        linked.add(`${i}:${r.target}`);
      }
    });
    return all.filter((e) => linked.has(`${e.paragraph}:${e.id}`));
  }
  const paragraphsById = new Map<string, Set<number>>();
  for (const e of all) {
    if (!paragraphsById.has(e.id)) paragraphsById.set(e.id, new Set());
    paragraphsById.get(e.id)!.add(e.paragraph);
  }
  return all.filter((e) => (paragraphsById.get(e.id)?.size ?? 0) > 1);
}

export function graphsFromSelectedEntities(extracted: ExtractedParagraph[], selected: EntityRecord[]): Graph[] {
  const labels = entityLabels(extracted);
  return extracted.map((p, i) => {
    const keep = new Set(selected.filter((e) => e.paragraph === i).map((e) => e.id));
    const rels = p.relations.filter((r) => keep.has(r.source) && keep.has(r.target));
    return buildGraph(p.entities.filter((e) => keep.has(e.id)), rels, labels, i, `p${i}`);
  });
}

/** Hubs of the merged diagram, by degree (ties by number of paragraphs). */
export function hubs(merged: Graph, k: number): GraphNode[] {
  const degree = new Map<string, number>();
  for (const e of merged.edges) {
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }
  return [...merged.nodes]
    .sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) || b.paragraphs.length - a.paragraphs.length)
    .slice(0, k);
}

/** Tool select (process 17): r58 + r8* + r59 (number of hubs) -> r60* diagrams containing those hubs. */
export function selectByHubs(merged: Graph, graphs: Graph[], k: number): Graph[] {
  const paragraphs = new Set(hubs(merged, k).flatMap((n) => n.paragraphs));
  return graphs.filter((g) => g.paragraph !== undefined && paragraphs.has(g.paragraph));
}

/** Tool match (process 19): r63 entity -> r64* matching merged nodes (same id or same label). */
export function matchEntityInMerged(merged: Graph, entity: EntityRecord, labels: Map<string, string>): string[] {
  const label = (labels.get(entity.id) ?? entity.label).trim().toLowerCase();
  return merged.nodes
    .filter((n) => n.id === entity.id || n.id === label || n.label.trim().toLowerCase() === label)
    .map((n) => n.id);
}

/** Tool modify (process 19): r64* -> r65, the merged diagram restricted to matches and their neighbours. */
export function focusGraph(graph: Graph, nodeIds: string[]): { graph: Graph; focus: string[] } {
  const keep = new Set(nodeIds);
  for (const e of graph.edges) {
    if (nodeIds.includes(e.source)) keep.add(e.target);
    if (nodeIds.includes(e.target)) keep.add(e.source);
  }
  return {
    graph: {
      key: `${graph.key}-focus`,
      nodes: graph.nodes.filter((n) => keep.has(n.id)),
      edges: graph.edges.filter((e) => keep.has(e.source) && keep.has(e.target)),
    },
    focus: nodeIds,
  };
}
