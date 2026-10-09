// [tool_1 modify]: metapath_strategy_1 (instruction record) + knowledge_graph_1 -> knowledge_graph_2

import type { InterpretivePath, KnowledgeGraph, MetapathStrategy } from "../../shared/types.ts";
import { pairKey } from "./compose.ts";

export const RELATIONS = ["SL", "interacts", "in_pathway", "participates_in", "associated_with", "targets"];

export function validateStrategy(s: MetapathStrategy, knownMetapaths: string[]): string | null {
  if (!s || typeof s !== "object") return "strategy missing";
  if (!["exclude_metapath", "downweight_relation", "upweight_relation", "remove_path_edges"].includes(s.action)) return "unknown action";
  if (s.action === "exclude_metapath" && !knownMetapaths.includes(s.metapath)) return "unknown metapath";
  if (s.action === "downweight_relation" || s.action === "upweight_relation") {
    if (!s.relation || !RELATIONS.includes(s.relation)) return "relation required";
    if (typeof s.factor !== "number" || !(s.factor > 0) || s.factor > 10) return "factor must be in (0, 10]";
    if (s.action === "downweight_relation" && s.factor >= 1) return "downweight factor must be < 1";
    if (s.action === "upweight_relation" && s.factor <= 1) return "upweight factor must be > 1";
  }
  if (s.action === "remove_path_edges" && !s.pathId) return "pathId required";
  return null;
}

export function applyStrategy(kg: KnowledgeGraph, strategy: MetapathStrategy, newVersion: number, path?: InterpretivePath): KnowledgeGraph {
  let edges = kg.edges.map((e) => ({ ...e }));
  const excludedMetapaths = [...kg.excludedMetapaths];
  switch (strategy.action) {
    case "exclude_metapath":
      if (!excludedMetapaths.includes(strategy.metapath)) excludedMetapaths.push(strategy.metapath);
      break;
    case "downweight_relation":
    case "upweight_relation":
      edges = edges.map((e) => (e.relation === strategy.relation ? { ...e, weight: e.weight * strategy.factor! } : e));
      break;
    case "remove_path_edges": {
      if (!path) throw new Error("suspect path not found");
      const drop = new Set(path.relations.map((r, i) => `${pairKey(path.nodes[i], path.nodes[i + 1])}|${r}`));
      edges = edges.filter((e) => !drop.has(`${pairKey(e.source, e.target)}|${e.relation}`));
      break;
    }
  }
  return { version: newVersion, nodes: kg.nodes, edges, excludedMetapaths };
}
