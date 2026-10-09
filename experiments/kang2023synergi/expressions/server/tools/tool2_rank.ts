// tool_2 execute: citation_graph + context_embeddings -> ranked_papers (personalized PageRank).
import type { CitationGraph, RankedPaper } from "../../shared/types.ts";
import { cosine } from "../provider.ts";

export const TOP_RANKED = 30;

export function rankPapers(
  graph: CitationGraph,
  nodeVecs: Map<string, number[]>,
  clipVecs: number[][],
  alpha = 0.85,
  iters = 40,
): RankedPaper[] {
  const ids = graph.nodes.map((n) => n.id);
  const idx = new Map(ids.map((id, i) => [id, i]));
  const adj: number[][] = ids.map(() => []);
  for (const e of graph.edges) {
    const a = idx.get(e.from);
    const b = idx.get(e.to);
    if (a === undefined || b === undefined) continue;
    adj[a].push(b);
    adj[b].push(a);
  }
  const seedSet = new Set(graph.seeds);
  // Teleport: seeds plus semantic similarity of each node to the selected clips.
  const tele = ids.map((id) => {
    const v = nodeVecs.get(id);
    const sim = v && clipVecs.length ? Math.max(...clipVecs.map((c) => cosine(c, v))) : 0;
    return (seedSet.has(id) ? 0.5 : 0) + Math.max(0, sim) ** 2 + 1e-4;
  });
  const tsum = tele.reduce((a, b) => a + b, 0);
  const p = tele.map((t) => t / tsum);
  let r = [...p];
  for (let k = 0; k < iters; k++) {
    const next = p.map((x) => (1 - alpha) * x);
    let dangling = 0;
    r.forEach((val, i) => {
      if (!adj[i].length) dangling += val;
      else for (const j of adj[i]) next[j] += (alpha * val) / adj[i].length;
    });
    for (let i = 0; i < next.length; i++) next[i] += alpha * dangling * p[i];
    r = next;
  }
  return graph.nodes
    .map((work, i) => ({ work, score: r[i], isSeed: seedSet.has(work.id) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_RANKED);
}
