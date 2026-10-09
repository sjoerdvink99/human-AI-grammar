// Process 2 of the design: r3 (selected spans) -> … -> r13_2 (labeled cluster tree).
// Each function is one transformation, named in PLAN.md.
import crypto from "node:crypto";
import type { CitationGraph, ClusterNode, Exploration, Highlight, Paper, Snippet } from "../shared/types.ts";
import { callModel } from "./model.ts";
import { getCitations, getPapersBatch, getReferences, searchPapers } from "./s2.ts";
import { buildClusterTree, internalNodes, leafSnippetIds } from "./cluster.ts";

type Emit = (step: string, actor: string, message: string) => void;

const STOP = new Set(
  "a an the and or of to in on for with by from as at is are was were be been being this that these those it its we our they their which who whom whose can could may might will would should into over under than then also such using use used based via between about across more most less very not no nor but if while when where how what why there here each other both all any some many much".split(" "),
);

/** Turn a highlighted span into a keyword query (deterministic). */
export function spanToQuery(text: string): string {
  const words = text
    .replace(/\[[^\]]*\]|\([^)]*\d{4}[^)]*\)/g, " ") // drop citation markers
    .toLowerCase()
    .match(/[a-z][a-z0-9-]{2,}/g) ?? [];
  const seen = new Set<string>();
  const kept: string[] = [];
  for (const w of words) if (!STOP.has(w) && !seen.has(w)) { seen.add(w); kept.push(w); }
  return kept.slice(0, 8).join(" ");
}

/** tool_6 extract: r3 -> r4 seed paper records */
export async function extractSeeds(spans: Highlight[], fallbackPaperId?: string): Promise<Paper[]> {
  const seeds = new Map<string, Paper>();
  for (const span of spans.slice(0, 5)) {
    const q = spanToQuery(span.text);
    if (!q) continue;
    for (const p of await searchPapers(q, 2)) if (p.paperId !== fallbackPaperId) seeds.set(p.paperId, p);
  }
  if (fallbackPaperId && seeds.size < 2) {
    const [doc] = await getPapersBatch([fallbackPaperId]);
    if (doc) seeds.set(doc.paperId, doc);
  }
  return [...seeds.values()].slice(0, 8);
}

/** tool_1 execute: r4 -> r5 local citation graph (one hop in both directions, with contexts) */
export async function buildGraph(seeds: Paper[]): Promise<CitationGraph> {
  const nodes: Record<string, Paper> = {};
  const edges: CitationGraph["edges"] = [];
  for (const s of seeds) nodes[s.paperId] = s;
  for (const s of seeds) {
    const safe = async <T,>(f: () => Promise<T[]>): Promise<T[]> => {
      try {
        return await f();
      } catch (e) {
        console.warn(`[tool_1] skipping a neighbourhood of ${s.paperId}: ${(e as Error).message}`);
        return [];
      }
    };
    for (const { paper, contexts } of await safe(() => getReferences(s.paperId, 60))) {
      if (!paper) continue;
      nodes[paper.paperId] ??= paper;
      edges.push({ citing: s.paperId, cited: paper.paperId, contexts });
    }
    for (const { paper, contexts } of await safe(() => getCitations(s.paperId, 40))) {
      if (!paper) continue;
      nodes[paper.paperId] ??= paper;
      edges.push({ citing: paper.paperId, cited: s.paperId, contexts });
    }
  }
  if (!edges.length) throw new Error("Could not fetch the citation neighbourhood of the seed papers (the paper API may be rate-limiting). Try again shortly.");
  return { nodes, edges, seedIds: seeds.map((s) => s.paperId) };
}

/** model_1 translate: r3 + r5 -> r6 relevance score per node */
export async function scoreNodes(spans: Highlight[], graph: CitationGraph): Promise<Record<string, number>> {
  const degree: Record<string, number> = {};
  for (const e of graph.edges) {
    degree[e.citing] = (degree[e.citing] ?? 0) + 1;
    degree[e.cited] = (degree[e.cited] ?? 0) + 1;
  }
  const candidates = Object.values(graph.nodes)
    .filter((p) => !graph.seedIds.includes(p.paperId))
    .sort((a, b) => (degree[b.paperId] ?? 0) - (degree[a.paperId] ?? 0) || (b.citationCount ?? 0) - (a.citationCount ?? 0))
    .slice(0, 80);
  const scores: Record<string, number> = {};
  for (const id of graph.seedIds) scores[id] = 1;
  if (!candidates.length) return scores;
  const list = candidates
    .map((p, i) => `${i}. ${p.title}${p.year ? ` (${p.year})` : ""}${p.abstract ? ` — ${p.abstract.slice(0, 220)}` : ""}`)
    .join("\n");
  const out = await callModel<{ scores: { i: number; score: number }[] }>({
    role: "model_1 translate",
    system:
      "You rate how relevant candidate papers are to passages a reader highlighted. Return a score from 0 (unrelated) to 1 (directly addresses the highlighted ideas) for every candidate index.",
    prompt: `Highlighted passages:\n${spans.map((s) => `- "${s.text}"`).join("\n")}\n\nCandidate papers (from the citation neighbourhood of related work):\n${list}\n\nScore every candidate.`,
    schema: {
      type: "object",
      properties: {
        scores: {
          type: "array",
          items: { type: "object", properties: { i: { type: "integer" }, score: { type: "number" } }, required: ["i", "score"] },
        },
      },
      required: ["scores"],
    },
  });
  for (const { i, score } of out.scores ?? []) {
    const p = candidates[i];
    if (p && Number.isFinite(score)) scores[p.paperId] = Math.max(0, Math.min(1, score));
  }
  for (const p of candidates) scores[p.paperId] ??= 0;
  return scores;
}

/** tool_2 execute: r5 + r6 -> r7 retrieved paper records (top-ranked, details fetched) */
export async function retrievePapers(graph: CitationGraph, scores: Record<string, number>, topN = 16): Promise<Paper[]> {
  const ranked = Object.keys(scores)
    .filter((id) => !graph.seedIds.includes(id) && scores[id] >= 0.3)
    .sort((a, b) => scores[b] - scores[a])
    .slice(0, topN);
  const ids = [...graph.seedIds, ...ranked];
  let detailed: Paper[] = [];
  try {
    detailed = await getPapersBatch(ids);
  } catch {
    /* fall back to graph metadata */
  }
  const byId = new Map(detailed.map((p) => [p.paperId, p]));
  return ids.map((id) => byId.get(id) ?? graph.nodes[id]).filter(Boolean);
}

export interface MatchedContext {
  text: string;
  paperId: string;
  sourcePaperId: string;
  kind: Snippet["kind"];
}

/** tool_3 match: r7 (+ graph contexts) -> r8 passages that talk about each retrieved paper */
export function matchContexts(papers: Paper[], graph: CitationGraph): MatchedContext[] {
  const out: MatchedContext[] = [];
  for (const p of papers) {
    let found = 0;
    for (const e of graph.edges) {
      if (e.cited === p.paperId) for (const c of e.contexts) { out.push({ text: c, paperId: p.paperId, sourcePaperId: e.citing, kind: "citation-context" }); found++; }
      else if (e.citing === p.paperId && graph.seedIds.includes(e.cited))
        for (const c of e.contexts) { out.push({ text: c, paperId: e.cited, sourcePaperId: p.paperId, kind: "citation-context" }); found++; }
    }
    if (!found) {
      const text = p.tldr || p.abstract;
      if (text) out.push({ text, paperId: p.paperId, sourcePaperId: p.paperId, kind: "abstract" });
    }
  }
  return out;
}

/** tool_4 extract: r8 -> r9 snippet records (cleaned, de-duplicated, capped) */
export function extractSnippets(contexts: MatchedContext[], perPaper = 4, max = 60): Snippet[] {
  const seen = new Set<string>();
  const count: Record<string, number> = {};
  const out: Snippet[] = [];
  for (const c of contexts) {
    let text = c.text.replace(/\s+/g, " ").trim();
    if (c.kind === "abstract") text = (text.match(/[^.!?]+[.!?]+/g) ?? [text]).slice(0, 2).join(" ").trim();
    if (text.length < 40) continue;
    if (text.length > 600) text = text.slice(0, 600) + "…";
    const key = text.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 120);
    if (seen.has(key)) continue;
    if ((count[c.paperId] ?? 0) >= perPaper) continue;
    seen.add(key);
    count[c.paperId] = (count[c.paperId] ?? 0) + 1;
    out.push({ id: "s" + crypto.createHash("sha1").update(key).digest("hex").slice(0, 10), text, paperId: c.paperId, sourcePaperId: c.sourcePaperId, kind: c.kind });
    if (out.length >= max) break;
  }
  return out;
}

/** model_2 translate: r9 -> r10 numeric vector per snippet (theme-membership vector). */
export async function embedSnippets(snippets: Snippet[]): Promise<{ themes: string[]; vectors: number[][] }> {
  const out = await callModel<{ themes: string[]; vectors: { i: number; v: number[] }[] }>({
    role: "model_2 translate",
    system:
      "You embed short scholarly passages as numeric vectors. First induce 8 to 12 distinct, fine-grained research themes that span the passages. Then, for every passage, output a vector with one weight in [0,1] per theme (same order), saying how strongly the passage is about that theme. Vectors must have exactly as many numbers as there are themes.",
    prompt: `Passages:\n${snippets.map((s, i) => `${i}. ${s.text}`).join("\n")}`,
    schema: {
      type: "object",
      properties: {
        themes: { type: "array", items: { type: "string" } },
        vectors: {
          type: "array",
          items: {
            type: "object",
            properties: { i: { type: "integer" }, v: { type: "array", items: { type: "number" } } },
            required: ["i", "v"],
          },
        },
      },
      required: ["themes", "vectors"],
    },
  });
  const k = out.themes?.length ?? 0;
  if (k < 2) throw new Error("model_2 translate returned too few themes");
  const vectors = snippets.map(() => new Array(k).fill(0));
  for (const { i, v } of out.vectors ?? []) {
    if (!vectors[i] || !Array.isArray(v)) continue;
    vectors[i] = Array.from({ length: k }, (_, j) => (Number.isFinite(v[j]) ? Math.max(0, Math.min(1, v[j])) : 0));
  }
  return { themes: out.themes, vectors };
}

/** tool_5 select: r9 + r10 -> r11 + r12 (drop snippets without a usable vector) */
export function filterSnippets(snippets: Snippet[], vectors: number[][]) {
  const kept: Snippet[] = [];
  const keptV: number[][] = [];
  snippets.forEach((s, i) => {
    if (vectors[i]?.some((x) => x > 0.05)) { kept.push(s); keptV.push(vectors[i]); }
  });
  return { snippets: kept, vectors: keptV };
}

/** model_3 generate~: r13_1 -> r14 labels for every internal cluster */
export async function labelClusters(tree: ClusterNode, snippets: Record<string, Snippet>, papers: Record<string, Paper>) {
  const nodes = internalNodes(tree);
  const blocks = nodes.map((n) => {
    const texts = leafSnippetIds(n).slice(0, 8).map((id) => {
      const s = snippets[id];
      const p = papers[s.paperId];
      return `  - [about: ${p?.title ?? "?"}] ${s.text.slice(0, 260)}`;
    });
    return `Cluster ${n.id} (${n.size} passages):\n${texts.join("\n")}`;
  });
  const out = await callModel<{ labels: { id: string; label: string; summary: string }[] }>({
    role: "model_3 generate",
    system:
      "You name clusters of scholarly passages for a literature map. For each cluster give a specific label of 2-7 words describing the shared idea (not generic words like 'Research' or 'Methods'), and a one-sentence summary. Sub-clusters should be distinguishable from their siblings.",
    prompt: blocks.join("\n\n"),
    schema: {
      type: "object",
      properties: {
        labels: {
          type: "array",
          items: {
            type: "object",
            properties: { id: { type: "string" }, label: { type: "string" }, summary: { type: "string" } },
            required: ["id", "label", "summary"],
          },
        },
      },
      required: ["labels"],
    },
  });
  const labels: Record<string, { label: string; summary: string }> = {};
  for (const l of out.labels ?? []) if (l.label?.trim()) labels[l.id] = { label: l.label.trim().slice(0, 80), summary: (l.summary ?? "").trim() };
  return labels;
}

/** tool_5 compose: r13_1 + r14 -> r13_2 (labels attached; unlabeled nodes get a placeholder) */
export function applyLabels(tree: ClusterNode, labels: Record<string, { label: string; summary: string }>): ClusterNode {
  let n = 0;
  const walk = (node: ClusterNode, depth: number): ClusterNode => {
    if (node.snippetId) return node;
    const l = labels[node.id];
    return {
      ...node,
      label: depth === 0 ? "All themes" : l?.label ?? `Unnamed cluster ${++n}`,
      summary: l?.summary,
      children: node.children.map((c) => walk(c, depth + 1)),
    };
  };
  return walk(tree, 0);
}

/** Process 2, end to end. */
export async function explore(docId: string, docTitle: string, spans: Highlight[], docPaperId: string | undefined, emit: Emit): Promise<Exploration> {
  emit("r4", "tool_6 extract", "Finding papers that match the selected passages…");
  const seeds = await extractSeeds(spans, docPaperId);
  if (!seeds.length) throw new Error("No papers matched the selected passages. Try highlighting more specific phrases.");
  emit("r5", "tool_1 execute", `Building citation graph around ${seeds.length} seed papers…`);
  const graph = await buildGraph(seeds);
  emit("r6", "model_1 translate", `Scoring ${Object.keys(graph.nodes).length} papers for relevance…`);
  const scores = await scoreNodes(spans, graph);
  emit("r7", "tool_2 execute", "Retrieving the most relevant papers…");
  const retrieved = await retrievePapers(graph, scores);
  emit("r8", "tool_3 match", "Matching citation contexts to retrieved papers…");
  const contexts = matchContexts(retrieved, graph);
  emit("r9", "tool_4 extract", `Extracting snippets from ${contexts.length} passages…`);
  const snippets = extractSnippets(contexts);
  if (snippets.length < 3) throw new Error("Too few passages found around these papers to build a map.");
  emit("r10", "model_2 translate", `Embedding ${snippets.length} snippets…`);
  const { themes, vectors } = await embedSnippets(snippets);
  emit("r11", "tool_5 select", "Filtering snippets…");
  const kept = filterSnippets(snippets, vectors);
  emit("r13", "tool_5 compose", "Clustering…");
  const tree1 = buildClusterTree(kept.snippets.map((s) => s.id), kept.vectors);
  const snippetMap = Object.fromEntries(kept.snippets.map((s) => [s.id, s]));
  const papers: Record<string, Paper> = {};
  for (const s of kept.snippets) for (const id of [s.paperId, s.sourcePaperId]) if (graph.nodes[id]) papers[id] = graph.nodes[id];
  for (const p of retrieved) papers[p.paperId] = p;
  emit("r14", "model_3 generate", "Naming clusters…");
  const labels = await labelClusters(tree1, snippetMap, papers);
  const tree = applyLabels(tree1, labels);
  return {
    id: "x" + Date.now().toString(36),
    createdAt: Date.now(),
    docId,
    docTitle,
    spans,
    seeds,
    papers,
    snippets: snippetMap,
    tree,
    scores,
    themes,
  };
}

/** Regenerate r14 for an existing r13 (the `~` on model_3 generate). */
export async function relabel(x: Exploration): Promise<ClusterNode> {
  const labels = await labelClusters(x.tree, x.snippets, x.papers);
  return applyLabels(x.tree, labels);
}
