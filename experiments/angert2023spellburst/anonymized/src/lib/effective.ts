// The code that is actually executed for a node: template instantiated with widget values (P5),
// with literal overrides applied (P7).
import type { ChartNode, Code, GraphContextNode, Graph } from './types';
import { instantiate } from './widgets';
import { applyLiterals } from './literals';

/** The editable source of a node: r14 template for widget nodes, otherwise its code. */
export function sourceCode(node: ChartNode): Code {
  return node.template ?? node.code;
}

export function effectiveCode(node: ChartNode): Code {
  const src = applyLiterals(sourceCode(node), node.literalOverrides ?? {});
  return node.template ? instantiate(src, node.widgetValues ?? {}) : src;
}

export function parentsOf(graph: Graph, id: string): string[] {
  return graph.edges.filter((e) => e.target === id).map((e) => e.source);
}

/** Compact form of r3 handed to the model where the design puts the graph in the model's context. */
export function graphContext(graph: Graph): GraphContextNode[] {
  return graph.nodes.map((n) => ({ id: n.id, label: n.label, instruction: n.instruction, parents: parentsOf(graph, n.id) }));
}
