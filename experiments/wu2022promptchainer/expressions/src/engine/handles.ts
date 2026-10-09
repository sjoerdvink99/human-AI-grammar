import type { Chain, ChainNode, InputHandles, MaybeValue, NodeKind, Value } from "./types";

const HANDLE_RE = /\{\{\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*\}\}/g;

/** [tool_1 extract]: node_prompt -> input_handles */
export function extractHandles(nodeId: string, prompt: string): InputHandles {
  const seen: string[] = [];
  for (const m of prompt.matchAll(HANDLE_RE)) if (!seen.includes(m[1])) seen.push(m[1]);
  return { nodeId, handles: seen };
}

/** [tool_1 modify]: chain_1 + input_handles -> chain_2 (ports updated, dangling edges removed). */
export function applyHandles(chain: Chain, ih: InputHandles): Chain {
  const node = chain.nodes.find((n) => n.id === ih.nodeId);
  if (!node) return chain;
  const same =
    (node.data.handles ?? []).length === ih.handles.length &&
    (node.data.handles ?? []).every((h, i) => h === ih.handles[i]);
  if (same) return chain;
  return {
    version: chain.version + 1,
    nodes: chain.nodes.map((n) => (n.id === ih.nodeId ? { ...n, data: { ...n.data, handles: ih.handles } } : n)),
    edges: chain.edges.filter((e) => e.target !== ih.nodeId || ih.handles.includes(e.targetHandle)),
  };
}

export function inputPorts(node: ChainNode): string[] {
  return fixedInputs(node.type) ?? node.data.handles ?? [];
}

function fixedInputs(kind: NodeKind): string[] | null {
  switch (kind) {
    case "input":
      return [];
    case "llm":
    case "classifier":
      return null;
    case "split":
    case "transform":
      return ["text"];
    case "filter":
      return ["items", "labels"];
    case "join":
    case "query":
    case "humanSelect":
      return ["items"];
    case "youtube":
      return ["query"];
    case "output":
      return ["value"];
  }
}

export function outputPorts(node: ChainNode): string[] {
  switch (node.type) {
    case "output":
      return [];
    case "classifier":
      return ["label", ...(node.data.categories ?? []).map((c) => `cat:${c}`)];
    default:
      return ["out"];
  }
}

export function valueToText(v: MaybeValue): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map((x) => valueToText(x)).join("\n");
  return JSON.stringify(v);
}

/** [tool_1 compose]: node_prompt + values -> filled_prompt */
export function fillPrompt(prompt: string, values: Record<string, MaybeValue>): string {
  return prompt.replace(HANDLE_RE, (_m, name: string) => valueToText(values[name] ?? ""));
}

/** Fill a template like "{{title}} — {{url}}" from a record or "{{item}}" from a scalar. */
export function fillItemTemplate(tpl: string, item: Value): string {
  return tpl.replace(HANDLE_RE, (_m, name: string) => {
    if (name === "item") return valueToText(item);
    if (item && typeof item === "object" && !Array.isArray(item)) return valueToText((item as Record<string, Value>)[name] ?? "");
    return "";
  });
}
