// Deterministic [tool …] steps. Shared by client and server.
import type {
  ColumnEvidence,
  ConceptMap,
  ConceptSpec,
  DataEvidence,
  Dataset,
  NodeContext,
} from "./types";

export function pathTo(map: ConceptMap, nodeId: string): string[] {
  const out: string[] = [];
  let cur: string | null = nodeId;
  while (cur) {
    const n: ConceptMap["nodes"][string] | undefined = map.nodes[cur];
    if (!n) break;
    out.unshift(n.label);
    cur = n.parentId;
  }
  return out;
}

/** [tool match] (P2, P3): r1_2 + r3 → r5 — locate the selected node and its neighbourhood. */
export function matchNodeContext(map: ConceptMap, nodeId: string): NodeContext {
  const node = map.nodes[nodeId];
  if (!node) throw new Error(`Unknown node ${nodeId}`);
  const parent = node.parentId ? map.nodes[node.parentId] : undefined;
  return {
    node: { id: node.id, label: node.label, description: node.description, columns: node.columns },
    path: pathTo(map, nodeId),
    children: node.childIds.map((c) => map.nodes[c]?.label).filter(Boolean) as string[],
    siblings: parent
      ? parent.childIds.filter((c) => c !== nodeId).map((c) => map.nodes[c]?.label).filter(Boolean) as string[]
      : [],
  };
}

const STOP = new Set(
  "a an the and or of to in on for with by from at is are be as this that these those it its into per vs".split(" "),
);

export function tokens(s: string): string[] {
  return s
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));
}

function stem(t: string): string {
  return t.replace(/(ing|ed|es|s)$/, "");
}

export function profileColumn(ds: Dataset, colIdx: number): Omit<ColumnEvidence, "score"> {
  const vals = ds.rows.map((r) => r[colIdx] ?? "").filter((v) => v !== "");
  const nums = vals.map(Number).filter((n) => Number.isFinite(n));
  const distinctSet = new Set(vals);
  const name = ds.columns[colIdx];
  let kind: ColumnEvidence["kind"];
  let summary: string;
  if (vals.length > 0 && nums.length / vals.length > 0.9) {
    kind = "numeric";
    const min = Math.min(...nums);
    const max = Math.max(...nums);
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    summary = `numeric; min ${round(min)}, max ${round(max)}, mean ${round(mean)}`;
  } else if (distinctSet.size <= Math.max(12, vals.length * 0.2)) {
    kind = "categorical";
    const counts = new Map<string, number>();
    vals.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
    const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
    summary = `categorical; ${distinctSet.size} values; top: ${top.map(([v, c]) => `${v} (${c})`).join(", ")}`;
  } else {
    kind = "text";
    summary = `text; ${distinctSet.size} distinct values`;
  }
  return { name, kind, distinct: distinctSet.size, summary, samples: [...distinctSet].slice(0, 5) };
}

function round(n: number) {
  return Math.round(n * 100) / 100;
}

/**
 * [tool match] (P2): r5 + r2 → r6 — match the node context against the dataset.
 * Linked columns score highest; otherwise token overlap between the node's path/description and
 * column names and values.
 */
export function matchDataEvidence(ctx: NodeContext, ds: Dataset, maxColumns = 6): DataEvidence {
  const qTokens = new Set(
    [ctx.node.label, ctx.node.description, ...ctx.path, ...ctx.children].flatMap(tokens).map(stem),
  );
  const scored: ColumnEvidence[] = ds.columns.map((col, i) => {
    const prof = profileColumn(ds, i);
    let score = 0;
    if (ctx.node.columns.includes(col)) score += 10;
    // identifier-like columns (all values distinct, non-numeric) carry no meaning unless linked
    else if (prof.kind === "text" && prof.distinct === ds.rows.length) return { ...prof, score: 0 };
    const nameToks = tokens(col).map(stem);
    score += nameToks.filter((t) => qTokens.has(t)).length * 3;
    const valueToks = prof.samples.flatMap(tokens).map(stem);
    score += valueToks.filter((t) => qTokens.has(t)).length;
    return { ...prof, score };
  });
  let matched = scored.filter((c) => c.score > 0).sort((a, b) => b.score - a.score);
  // If nothing matches, fall back to an overview of all columns so the model can still ground itself.
  if (matched.length === 0) matched = scored.slice(0, maxColumns);
  matched = matched.slice(0, maxColumns);
  const names = matched.map((m) => m.name);
  const idx = names.map((n) => ds.columns.indexOf(n));
  const sampleRows = ds.rows.slice(0, 5).map((r) => Object.fromEntries(idx.map((i, k) => [names[k], r[i] ?? ""])));
  return { datasetName: ds.name, rowCount: ds.rows.length, matchedColumns: matched, sampleRows };
}

/**
 * [tool extract] (P4): r1_3 + r13 → r15 — pull the concept's specification out of the map,
 * including the profiles of its linked columns (descendants' columns are included too).
 */
export function extractConceptSpec(map: ConceptMap, nodeId: string, ds: Dataset | null): ConceptSpec {
  const node = map.nodes[nodeId];
  if (!node) throw new Error(`Unknown node ${nodeId}`);
  const cols = new Set<string>(node.columns);
  const walk = (id: string) => {
    const n = map.nodes[id];
    n.columns.forEach((c) => cols.add(c));
    n.childIds.forEach(walk);
  };
  walk(nodeId);
  const columns = [...cols]
    .filter((c) => !ds || ds.columns.includes(c))
    .map((c) => {
      if (!ds) return { name: c, kind: "unknown", samples: [] };
      const p = profileColumn(ds, ds.columns.indexOf(c));
      return { name: c, kind: p.summary, samples: p.samples };
    });
  return {
    label: node.label,
    description: node.description,
    path: pathTo(map, nodeId),
    columns,
    childConcepts: node.childIds.map((c) => ({ label: map.nodes[c].label, description: map.nodes[c].description })),
  };
}
