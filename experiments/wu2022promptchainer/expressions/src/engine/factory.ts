import { extractHandles } from "./handles";
import type { ChainNode, NodeData, NodeKind } from "./types";

export function defaultData(kind: NodeKind, label: string): NodeData {
  switch (kind) {
    case "llm": {
      const prompt = "{{input}}";
      return { label, op: "generate", role: "model_1", prompt, handles: extractHandles("", prompt).handles, mapOver: "" };
    }
    case "classifier": {
      const prompt = "Classify the following text.\n\n{{input}}";
      return { label, op: "assign", role: "model_1", prompt, handles: ["input"], categories: ["yes", "no"], mapOver: "" };
    }
    case "split":
      return { label, splitMode: "lines", separator: "---" };
    case "filter":
      return { label, allowed: [], fallback: "" };
    case "join":
      return { label, itemTemplate: "{{item}}", joiner: "\\n", prefix: "", suffix: "" };
    case "query":
      return { label, queryTemplate: "{{item}}", maxResults: 1 };
    case "transform":
      return { label, rules: [{ find: "", replace: "", flags: "g" }] };
    default:
      return { label };
  }
}

export function makeNode(kind: NodeKind, label: string, position: { x: number; y: number }): ChainNode {
  const id = `${kind}_${Math.random().toString(36).slice(2, 7)}`;
  return { id, type: kind, position, data: defaultData(kind, label) };
}
