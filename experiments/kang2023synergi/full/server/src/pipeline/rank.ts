/**
 * model_1 translate: selected_clips + citation_graph -> context_embeddings
 * tool_2 execute:    context-sensitive belief propagation -> ranked_papers
 */
import type { Work } from '../types.js';
import { cosine, embed, mean } from '../model/embeddings.js';
import type { CitationGraph } from './citationGraph.js';

export interface ContextEmbeddings {
  clip: number[]; // mean clip embedding (the "context")
  nodes: Map<string, number[]>;
}

export async function embedContext(clipTexts: string[], graph: CitationGraph): Promise<ContextEmbeddings> {
  const ids = [...graph.nodes.keys()];
  const texts = ids.map((id) => {
    const w = graph.nodes.get(id)!;
    return `${w.title}. ${(w.abstract || '').slice(0, 600)}`;
  });
  const [clipVecs, nodeVecs] = await Promise.all([embed('model_1', clipTexts), embed('model_1', texts)]);
  return { clip: mean(clipVecs), nodes: new Map(ids.map((id, i) => [id, nodeVecs[i]])) };
}

/**
 * Loopy belief propagation on the undirected citation graph. Node priors come from
 * similarity to the clip context; messages along an edge are weighted by how relevant
 * both endpoints are to the context, so propagation is context-sensitive. Seeds are clamped.
 */
export function beliefPropagation(
  graph: CitationGraph,
  emb: ContextEmbeddings,
  { damping = 0.6, iterations = 20 } = {},
): { work: Work; score: number }[] {
  const ids = [...graph.nodes.keys()];
  const prior = new Map<string, number>();
  for (const id of ids) prior.set(id, graph.seeds.has(id) ? 1 : Math.max(0, cosine(emb.nodes.get(id) || [], emb.clip)));
  const nbrs = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const [a, b] of graph.edges) {
    nbrs.get(a)?.push(b);
    nbrs.get(b)?.push(a);
  }
  let belief = new Map(prior);
  for (let it = 0; it < iterations; it++) {
    const next = new Map<string, number>();
    for (const id of ids) {
      if (graph.seeds.has(id)) {
        next.set(id, 1);
        continue;
      }
      const ns = nbrs.get(id)!;
      let num = 0;
      let den = 0;
      for (const n of ns) {
        const w = (prior.get(id)! + prior.get(n)!) / 2;
        num += w * belief.get(n)!;
        den += w;
      }
      const msg = den > 0 ? num / den : 0;
      // connectivity bonus: papers linked to several seeds/relevant papers gain support
      const support = Math.min(1, Math.log1p(ns.length) / Math.log(10));
      next.set(id, (1 - damping) * prior.get(id)! + damping * msg * support);
    }
    belief = next;
  }
  return ids
    .filter((id) => !graph.seeds.has(id))
    .map((id) => ({ work: graph.nodes.get(id)!, score: belief.get(id)! }))
    .sort((a, b) => b.score - a.score);
}
