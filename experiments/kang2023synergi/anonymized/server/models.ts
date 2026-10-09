// The three model roles of process 2. One prompt per operation, built only from the
// representations present in the state preceding the step.
import type { ClusterLabel, Concept, ConceptMap, ConceptScore, Highlight, NodeWeight, TermGraph } from '../shared/types.js';
import { callModelJson } from './llm.js';

function focusText(focus: Highlight[]): string {
  return focus.map((h, i) => `[${i + 1}] "${h.text}" (from "${h.docTitle}")`).join('\n');
}

function validateScores(ids: string[], key: 'weight' | 'score') {
  return (v: unknown): Array<{ id: string; value: number }> => {
    const arr = (Array.isArray(v) ? v : (v as Record<string, unknown>)?.items) as unknown;
    if (!Array.isArray(arr)) throw new Error('expected a JSON array');
    const map = new Map<string, number>();
    for (const it of arr as Array<Record<string, unknown>>) {
      const id = String(it?.id ?? '');
      const raw = Number(it?.[key]);
      if (!ids.includes(id) || !Number.isFinite(raw)) continue;
      map.set(id, Math.min(1, Math.max(0, raw)));
    }
    const missing = ids.filter((id) => !map.has(id));
    if (missing.length > Math.ceil(ids.length * 0.2)) throw new Error(`missing ${key} for ids: ${missing.slice(0, 8).join(', ')}`);
    return ids.map((id) => ({ id, value: map.get(id) ?? 0 }));
  };
}

/** [model_1 translate] r3 + r5 (term graph) → r6 (interest weight per node, 0–1). */
export async function model1_translate(focus: Highlight[], graph: TermGraph): Promise<NodeWeight[]> {
  const ids = graph.nodes.map((n) => n.id);
  const nodes = graph.nodes.map((n) => `${n.id}: "${n.label}"${n.isQuery ? ' (from highlight)' : ''}`).join('\n');
  const edges = graph.edges.map((e) => `${e.source} -- ${e.target} (co-occurs ${e.weight}x)`).join('\n');
  const res = await callModelJson({
    system: 'You translate a term co-occurrence graph into numeric query weights. You reply with JSON only.',
    prompt: `A reader highlighted these passages:\n${focusText(focus)}\n\nTerm graph built from the corpus around those highlights.\nNodes:\n${nodes}\n\nEdges:\n${edges}\n\nFor every node, give a weight between 0 and 1 for how strongly it expresses what the reader is interested in, judged from the highlights and the node's position in the graph. Generic or off-topic terms get low weights.\nReply with a JSON array: [{"id": "<node id>", "weight": <0..1>}, ...] covering all ${ids.length} nodes.`,
  }, validateScores(ids, 'weight'));
  return res.map(({ id, value }) => ({ id, weight: value }));
}

/** [model_2 translate] r3 + r9 (concept candidates) → r10 (relevance per concept, 0–1). */
export async function model2_translate(focus: Highlight[], concepts: Concept[]): Promise<ConceptScore[]> {
  const ids = concepts.map((c) => c.id);
  const list = concepts.map((c) => `${c.id}: "${c.concept}"`).join('\n');
  const res = await callModelJson({
    system: 'You score candidate concepts for relevance to a reader\'s highlights. You reply with JSON only.',
    prompt: `A reader highlighted these passages:\n${focusText(focus)}\n\nCandidate concepts extracted from related passages in the corpus:\n${list}\n\nFor every candidate give a score between 0 and 1: high when the concept is a meaningful, specific idea that helps the reader explore what the highlights are about; low for fragments, generic words, or unrelated ideas.\nReply with a JSON array: [{"id": "<concept id>", "score": <0..1>}, ...] covering all ${ids.length} candidates.`,
  }, validateScores(ids, 'score'));
  return res.map(({ id, value }) => ({ id, score: value }));
}

/** [model_3 generate]~ r13_1 (concept graph) → r14 (one label per cluster). */
export async function model3_generate(graph: ConceptMap): Promise<ClusterLabel[]> {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const clusters = graph.clusters.map((c) => `cluster ${c.cluster}: ${c.nodeIds.map((id) => byId.get(id)?.label).join(', ')}`).join('\n');
  const wanted = graph.clusters.map((c) => c.cluster);
  return callModelJson({
    system: 'You name clusters of concepts in a concept map. You reply with JSON only.',
    prompt: `A concept map has these clusters of related concepts:\n${clusters}\n\nWrite a short theme label (2 to 5 words, Title Case, no punctuation) for each cluster that captures what its concepts have in common. Labels must be distinct.\nReply with a JSON array: [{"cluster": <number>, "label": "<label>"}, ...] covering clusters ${wanted.join(', ')}.`,
  }, (v) => {
    if (!Array.isArray(v)) throw new Error('expected a JSON array');
    const out: ClusterLabel[] = [];
    for (const it of v as Array<Record<string, unknown>>) {
      const cluster = Number(it?.cluster);
      const label = String(it?.label ?? '').replace(/[^\p{L}\p{N} '-]/gu, '').trim();
      if (!wanted.includes(cluster) || !label) continue;
      const words = label.split(/\s+/).length;
      if (words > 6) throw new Error(`label too long for cluster ${cluster}`);
      if (out.some((o) => o.label.toLowerCase() === label.toLowerCase())) throw new Error(`duplicate label "${label}"`);
      out.push({ cluster, label });
    }
    const missing = wanted.filter((w) => !out.some((o) => o.cluster === w));
    if (missing.length) throw new Error(`missing labels for clusters ${missing.join(', ')}`);
    return out;
  });
}
