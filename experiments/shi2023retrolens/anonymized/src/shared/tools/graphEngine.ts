// tool_3: the deterministic graph engine used by processes 1 (assign lives in analyze.ts), 2 and 5.
import type {
  Flowchart,
  FlowEdge,
  FlowNode,
  GroupQuery,
  SnippetSelection,
  SubgraphScore,
  SubgraphSel,
} from "../types";

/* ---------------- validation of generative output (process 2) ---------------- */

/** Repair a model-produced flowchart: unique ids, no dangling or duplicate edges. */
export function sanitizeFlowchart(fc: Flowchart): { flowchart: Flowchart; warnings: string[] } {
  const warnings: string[] = [];
  const seen = new Set<string>();
  const nodes: FlowNode[] = [];
  for (const n of fc.nodes) {
    let id = n.id.trim().replace(/\s+/g, "_");
    if (seen.has(id)) {
      warnings.push(`duplicate node id "${id}" dropped`);
      continue;
    }
    seen.add(id);
    nodes.push({ ...n, id, code: n.code ?? "" });
  }
  const edgeKeys = new Set<string>();
  const edges: FlowEdge[] = [];
  for (const e of fc.edges) {
    if (!seen.has(e.source) || !seen.has(e.target)) {
      warnings.push(`edge ${e.source}→${e.target} refers to a missing node and was dropped`);
      continue;
    }
    const key = `${e.source}|${e.target}|${e.label ?? ""}`;
    if (edgeKeys.has(key)) continue;
    edgeKeys.add(key);
    edges.push(e);
  }
  return { flowchart: { title: fc.title ?? "", nodes, edges }, warnings };
}

/* ---------------- process 2: [tool_3 select] ---------------- */

/** Pick the highest-scoring candidate (ties → first). Returns its index. */
export function selectBest(scores: number[]): number {
  let best = 0;
  scores.forEach((s, i) => {
    if (s > scores[best]) best = i;
  });
  return best;
}

/* ---------------- helpers ---------------- */

function undirectedAdjacency(fc: Flowchart): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  for (const n of fc.nodes) adj.set(n.id, new Set());
  for (const e of fc.edges) {
    adj.get(e.source)?.add(e.target);
    adj.get(e.target)?.add(e.source);
  }
  return adj;
}

function bfs(adj: Map<string, Set<string>>, starts: string[], maxDepth = Infinity): Map<string, number> {
  const dist = new Map<string, number>();
  const queue: string[] = [];
  for (const s of starts) {
    if (adj.has(s) && !dist.has(s)) {
      dist.set(s, 0);
      queue.push(s);
    }
  }
  while (queue.length) {
    const cur = queue.shift()!;
    const d = dist.get(cur)!;
    if (d >= maxDepth) continue;
    for (const nb of adj.get(cur) ?? []) {
      if (!dist.has(nb)) {
        dist.set(nb, d + 1);
        queue.push(nb);
      }
    }
  }
  return dist;
}

function shortestPath(adj: Map<string, Set<string>>, from: string, to: string): string[] | null {
  const prev = new Map<string, string | null>([[from, null]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift()!;
    if (cur === to) break;
    for (const nb of adj.get(cur) ?? []) {
      if (!prev.has(nb)) {
        prev.set(nb, cur);
        queue.push(nb);
      }
    }
  }
  if (!prev.has(to)) return null;
  const path: string[] = [];
  for (let c: string | null = to; c !== null; c = prev.get(c) ?? null) path.unshift(c);
  return path;
}

function isConnected(adj: Map<string, Set<string>>, ids: string[]): boolean {
  if (ids.length <= 1) return true;
  const set = new Set(ids);
  const seen = new Set([ids[0]]);
  const stack = [ids[0]];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const nb of adj.get(cur) ?? []) {
      if (set.has(nb) && !seen.has(nb)) {
        seen.add(nb);
        stack.push(nb);
      }
    }
  }
  return seen.size === set.size;
}

const keyOf = (ids: string[]) => [...ids].sort().join("|");

/* ---------------- process 5 ---------------- */

/** [tool_3 extract] r11* + r12 → r13*: neighbourhoods (radius 0..hops) around each selected node. */
export function extractNeighborhoods(
  fc: Flowchart,
  selection: SnippetSelection[],
  query: GroupQuery,
): SubgraphSel[] {
  const adj = undirectedAdjacency(fc);
  const out: SubgraphSel[] = [];
  for (const sel of selection) {
    for (let r = Math.min(1, query.hops); r <= query.hops; r++) {
      const dist = bfs(adj, [sel.nodeId], r);
      const ids = [...dist.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
      out.push({ id: `x${out.length}`, nodeIds: ids, origin: `${r}-hop around ${sel.nodeId}` });
    }
  }
  return out;
}

/** Trim a node set to maxSize, keeping nodes closest to the selected nodes. */
function trimToSize(adj: Map<string, Set<string>>, ids: string[], anchors: string[], maxSize: number): string[] {
  if (ids.length <= maxSize) return ids;
  const set = new Set(ids);
  const sub = new Map<string, Set<string>>();
  for (const id of ids) sub.set(id, new Set([...(adj.get(id) ?? [])].filter((x) => set.has(x))));
  const dist = bfs(sub, anchors.filter((a) => set.has(a)));
  return ids
    .slice()
    .sort((a, b) => (dist.get(a) ?? 99) - (dist.get(b) ?? 99))
    .slice(0, maxSize);
}

/** [tool_3 compose] r13* + r12 → r14*: singles, pairwise unions and the full union, made connected. */
export function composeSubgraphs(
  fc: Flowchart,
  extracted: SubgraphSel[],
  selection: SnippetSelection[],
  query: GroupQuery,
): SubgraphSel[] {
  const adj = undirectedAdjacency(fc);
  const anchors = selection.map((s) => s.nodeId);
  const raw: { ids: string[]; origin: string }[] = extracted.map((e) => ({ ids: e.nodeIds, origin: e.origin }));
  for (let i = 0; i < extracted.length; i++)
    for (let j = i + 1; j < extracted.length; j++)
      raw.push({
        ids: [...new Set([...extracted[i].nodeIds, ...extracted[j].nodeIds])],
        origin: `${extracted[i].origin} ∪ ${extracted[j].origin}`,
      });
  if (anchors.length > 1) raw.push({ ids: [...anchors], origin: "selected nodes" });

  const out: SubgraphSel[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    let ids = [...r.ids];
    let origin = r.origin;
    if (!isConnected(adj, ids)) {
      // connect components via shortest paths from the first node
      for (const id of r.ids) {
        const p = shortestPath(adj, ids[0], id);
        if (p) for (const n of p) if (!ids.includes(n)) ids.push(n);
      }
      origin += " (+ connecting path)";
    }
    ids = trimToSize(adj, ids, anchors, query.maxSize);
    if (ids.length < 2 || !isConnected(adj, ids)) continue;
    const k = keyOf(ids);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ id: `c${out.length}`, nodeIds: ids, origin });
  }
  return out;
}

/** [tool_3 evaluate] r14* → r15*: score each composed subgraph. */
export function evaluateSubgraphs(
  fc: Flowchart,
  composed: SubgraphSel[],
  selection: SnippetSelection[],
  query: GroupQuery,
): SubgraphScore[] {
  const total = Math.max(fc.nodes.length, 1);
  const anchors = new Set(selection.map((s) => s.nodeId));
  return composed.map((c) => {
    const set = new Set(c.nodeIds);
    let internal = 0;
    let boundary = 0;
    for (const e of fc.edges) {
      const a = set.has(e.source);
      const b = set.has(e.target);
      if (a && b) internal++;
      else if (a || b) boundary++;
    }
    const cohesion = internal + boundary === 0 ? 0 : internal / (internal + boundary);
    const compactness = 1 - c.nodeIds.length / total;
    const coverage = anchors.size === 0 ? 0 : c.nodeIds.filter((id) => anchors.has(id)).length / anchors.size;
    const w = { cohesion: 0.2, compactness: 0.2, coverage: 0.2 };
    w[query.objective] = 0.6;
    const score = w.cohesion * cohesion + w.compactness * compactness + w.coverage * coverage;
    return { score, cohesion, compactness, coverage };
  });
}

/** [tool_3 rank] r14* + r15* → r16*: sort by score, keep the top k. */
export function rankSubgraphs(
  composed: SubgraphSel[],
  scores: SubgraphScore[],
  k = 8,
): { ranked: SubgraphSel[]; scores: SubgraphScore[] } {
  const order = composed.map((_, i) => i).sort((a, b) => scores[b].score - scores[a].score).slice(0, k);
  return { ranked: order.map((i) => composed[i]), scores: order.map((i) => scores[i]) };
}

/** [human modify] with r17: collapse the chosen subgraph into one group node. */
export function collapseSubgraph(fc: Flowchart, sel: SubgraphSel, label: string): Flowchart {
  const set = new Set(sel.nodeIds);
  const members = fc.nodes.filter((n) => set.has(n.id));
  let n = 1;
  while (fc.nodes.some((x) => x.id === `group_${n}`)) n++;
  const gid = `group_${n}`;
  const group: FlowNode = {
    id: gid,
    kind: "group",
    label: label.trim() || `Group ${n}`,
    code: members.map((m) => m.code).filter(Boolean).join("\n"),
    members,
  };
  const nodes: FlowNode[] = [];
  let inserted = false;
  for (const node of fc.nodes) {
    if (set.has(node.id)) {
      if (!inserted) {
        nodes.push(group);
        inserted = true;
      }
    } else nodes.push(node);
  }
  const keys = new Set<string>();
  const edges: FlowEdge[] = [];
  for (const e of fc.edges) {
    const s = set.has(e.source) ? gid : e.source;
    const t = set.has(e.target) ? gid : e.target;
    if (s === gid && t === gid) continue;
    const k = `${s}|${t}|${e.label ?? ""}`;
    if (keys.has(k)) continue;
    keys.add(k);
    edges.push({ ...e, source: s, target: t });
  }
  return { title: fc.title, nodes, edges };
}

/** Run the four tool_3 steps of process 5 in order, returning every intermediate. */
export function proposeGroups(fc: Flowchart, selection: SnippetSelection[], query: GroupQuery) {
  const extracted = extractNeighborhoods(fc, selection, query); // r13_1*
  const composed = composeSubgraphs(fc, extracted, selection, query); // r14_1*
  const evaluated = evaluateSubgraphs(fc, composed, selection, query); // r15_1*
  const { ranked, scores } = rankSubgraphs(composed, evaluated); // r16_1*
  return { extracted, composed, evaluated, ranked, scores };
}
