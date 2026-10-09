// The three model roles of the design. Each builds its input only from the preceding state.
import type { CitationContext, CitationGraph, Clip, ThreadNode } from "../shared/types.ts";
import { completeJson, embed } from "./provider.ts";

/** [model_1 translate] selected_clips_1 + citation_graph_1 -> context_embeddings_1 */
export async function embedGraphContext(clips: Clip[], graph: CitationGraph, onProgress?: (d: number, t: number) => void) {
  const clipTexts = clips.map((c) => c.text);
  const nodeTexts = graph.nodes.map((n) => `${n.title}. ${(n.abstract ?? "").slice(0, 300)}`);
  const vecs = await embed([...clipTexts, ...nodeTexts], onProgress);
  const clipVecs = vecs.slice(0, clipTexts.length);
  const nodeVecs = new Map(graph.nodes.map((n, i) => [n.id, vecs[clipTexts.length + i]]));
  return { clipVecs, nodeVecs };
}

/** [model_2 translate] citation_contexts_1 -> citation_embeddings_1 */
export async function embedCitationContexts(contexts: CitationContext[], onProgress?: (d: number, t: number) => void) {
  return embed(
    contexts.map((c) => c.sentence),
    onProgress,
  );
}

export interface ThreadLabel {
  id: string;
  label: string;
  summary: string;
}

/** [model_3 generate]~ thread_hierarchy_1 -> thread_labels_1 */
export async function generateThreadLabels(tree: ThreadNode, contexts: Record<string, CitationContext>): Promise<ThreadLabel[]> {
  const nodes: { node: ThreadNode; parent?: string; depth: number }[] = [];
  const walk = (n: ThreadNode, depth: number, parent?: string) => {
    if (depth > 0) nodes.push({ node: n, parent, depth });
    n.children.forEach((c) => walk(c, depth + 1, depth > 0 ? n.id : undefined));
  };
  walk(tree, 0);
  if (!nodes.length) nodes.push({ node: tree, depth: 0 });
  const expected = new Set(nodes.map((n) => n.node.id));

  const blocks = nodes.map(({ node, parent }) => {
    const sents = node.contextIds
      .slice(0, 8)
      .map((id) => contexts[id])
      .filter(Boolean)
      .map((c) => `  - "${c.sentence.slice(0, 260)}" (cites: ${c.cited.map((r) => r.title).slice(0, 2).join("; ").slice(0, 120)})`);
    return `[${node.id}]${parent ? ` (sub-thread of ${parent})` : " (top-level thread)"} — ${node.contextIds.length} citation sentences, e.g.\n${sents.join("\n")}`;
  });

  const prompt = `You help a researcher see the "threads" of prior work in a literature.
Below are clusters of citation sentences taken from papers. Each cluster is one thread; some are sub-threads of another.
For EVERY cluster id, write:
- "label": a specific, informative name for the research thread (3-9 words, no ending period). Describe the shared idea or claim, not the word "papers". Sibling labels must be clearly distinct; sub-thread labels should be more specific than their parent.
- "summary": one sentence (max 30 words) saying what this line of work argues or does.
Return ONLY JSON: [{"id": "...", "label": "...", "summary": "..."}, ...]

${blocks.join("\n\n")}`;

  const valid = (v: unknown): v is ThreadLabel[] =>
    Array.isArray(v) &&
    v.every((x) => x && typeof x.id === "string" && typeof x.label === "string" && x.label.length > 0 && x.label.length <= 100 && typeof x.summary === "string") &&
    [...expected].every((id) => v.some((x: ThreadLabel) => x.id === id));
  const labels = await completeJson(prompt, valid, { model: process.env.LABEL_MODEL ?? "sonnet" }, 2);
  return labels.filter((l) => expected.has(l.id)).map((l) => ({ ...l, label: l.label.replace(/\.$/, "").trim() }));
}
