import type { Dataset, Doc, PipelineGraph, Row } from "./types";

/** Default r2 for a dataset: the longest-text column feeds the text output, the rest feed metadata. */
export function defaultPipeline(ds: Dataset): PipelineGraph {
  const avgLen = (c: string) => ds.rows.reduce((s, r) => s + (r.values[c]?.length ?? 0), 0) / Math.max(1, ds.rows.length);
  const textCol = [...ds.columns].sort((a, b) => avgLen(b) - avgLen(a))[0];
  const nodes: PipelineGraph["nodes"] = [
    ...ds.columns.map((c) => ({ id: `col:${c}`, kind: "column" as const, column: c, label: c })),
    { id: "out:text", kind: "output", output: "text", label: "Document text" },
    { id: "out:meta", kind: "output", output: "meta", label: "Metadata" },
  ];
  const edges = textCol ? [{ from: `col:${textCol}`, to: "out:text" }] : [];
  ds.columns.filter((c) => c !== textCol).slice(0, 3).forEach((c) => edges.push({ from: `col:${c}`, to: "out:meta" }));
  return { format: "system-x-pipeline", version: 1, nodes, edges, separator: " — " };
}

export function columnsFor(g: PipelineGraph, output: "text" | "meta"): string[] {
  const target = g.nodes.find((n) => n.kind === "output" && n.output === output);
  if (!target) return [];
  return g.nodes
    .filter((n) => n.kind === "column" && g.edges.some((e) => e.from === n.id && e.to === target.id))
    .map((n) => n.column!);
}

export function docText(g: PipelineGraph, row: Row): string {
  return columnsFor(g, "text")
    .map((c) => row.values[c] ?? "")
    .filter(Boolean)
    .join(g.separator);
}

/** r1 + r2 -> document collection */
export function documents(ds: Dataset, g: PipelineGraph): Doc[] {
  return ds.rows.map((r) => ({ rowId: r.id, text: docText(g, r) }));
}

/** Validate an imported r2 against the dataset's columns. Throws with a readable message. */
export function validatePipeline(raw: unknown, ds: Dataset | null): PipelineGraph {
  const g = raw as PipelineGraph;
  if (!g || typeof g !== "object") throw new Error("pipeline must be an object");
  if (g.format !== "system-x-pipeline") throw new Error('missing format: "system-x-pipeline"');
  if (!Array.isArray(g.nodes) || !Array.isArray(g.edges)) throw new Error("pipeline needs nodes and edges");
  const ids = new Set(g.nodes.map((n) => n.id));
  for (const e of g.edges) if (!ids.has(e.from) || !ids.has(e.to)) throw new Error(`edge ${e.from} -> ${e.to} refers to a missing node`);
  if (!g.nodes.some((n) => n.output === "text")) throw new Error("pipeline needs a text output node");
  if (ds) {
    const missing = g.nodes.filter((n) => n.kind === "column" && !ds.columns.includes(n.column!)).map((n) => n.column);
    if (missing.length) throw new Error(`columns not in dataset: ${missing.join(", ")}`);
    // add nodes for dataset columns the imported pipeline does not mention
    for (const c of ds.columns)
      if (!g.nodes.some((n) => n.column === c)) g.nodes.unshift({ id: `col:${c}`, kind: "column", column: c, label: c });
  }
  return { ...g, separator: typeof g.separator === "string" ? g.separator : " — ", version: 1 };
}
