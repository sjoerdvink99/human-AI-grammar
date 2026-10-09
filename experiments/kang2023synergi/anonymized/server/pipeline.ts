// Process 2: from focus highlights (r3) to a labeled concept map (r13_2).
// Deterministic tool steps live here; model steps are in models.ts.
import type {
  ClusterLabel, Concept, ConceptMap, ConceptScore, DocHit, ExplorationTrace, GraphEdge, Highlight,
  NodeWeight, Passage, QueryTerm, TermGraph,
} from '../shared/types.js';
import type { Corpus } from './corpus.js';
import { extractTerms } from './corpusTool.js';
import { model1_translate, model2_translate, model3_generate } from './models.js';
import { phrases, tokenize } from './text.js';

/** [tool_1 execute] r4 (query terms) → r5 (term co-occurrence graph from the corpus). */
export function tool1_execute(corpus: Corpus, terms: QueryTerm[], neighbours = 4, maxNodes = 28): TermGraph {
  const sentences = corpus.allSentences();
  const nodes = new Map<string, { id: string; label: string; isQuery?: boolean }>();
  const edges: GraphEdge[] = [];
  for (const t of terms) nodes.set(t.term, { id: t.term, label: corpus.display(t.term), isQuery: true });
  for (const t of terms) {
    const co = new Map<string, number>();
    for (const s of sentences) {
      if (!s.keys.has(t.term)) continue;
      for (const k of s.keys) if (k !== t.term && !t.term.includes(k) && !k.includes(t.term)) co.set(k, (co.get(k) ?? 0) + 1);
    }
    // rank neighbours by co-occurrence × idf (a PMI-like association)
    const sorted = [...co.entries()]
      .map(([k, c]) => ({ k, c, s: c * corpus.idf(k) * (k.includes(' ') ? 1.3 : 1) }))
      .sort((a, b) => b.s - a.s);
    const ranked: typeof sorted = [];
    for (const r of sorted) {
      if (ranked.length >= neighbours) break;
      // skip sub- or super-phrases of a neighbour already chosen
      if (ranked.some((x) => x.k.includes(r.k) || r.k.includes(x.k))) continue;
      ranked.push(r);
    }
    for (const { k, c } of ranked) {
      if (!nodes.has(k)) {
        if (nodes.size >= maxNodes) continue;
        nodes.set(k, { id: k, label: corpus.display(k) });
      }
      edges.push({ source: t.term, target: k, weight: c });
    }
  }
  // links between query terms themselves
  const q = terms.map((t) => t.term);
  for (let i = 0; i < q.length; i++) for (let j = i + 1; j < q.length; j++) {
    const c = sentences.filter((s) => s.keys.has(q[i]) && s.keys.has(q[j])).length;
    if (c > 0) edges.push({ source: q[i], target: q[j], weight: c });
  }
  return { nodes: [...nodes.values()], edges };
}

/** [tool_2 execute] r6 (node weights) → r7 (documents), weighted BM25 over the corpus. */
export function tool2_execute(corpus: Corpus, weights: NodeWeight[], max = 8): DocHit[] {
  const k1 = 1.2, b = 0.75;
  const q = weights.filter((w) => w.weight > 0.05);
  const hits: DocHit[] = [];
  for (const d of corpus.docs.values()) {
    let score = 0;
    for (const { id, weight } of q) {
      const tf = d.tf.get(id) ?? 0;
      if (!tf) continue;
      score += weight * corpus.idf(id) * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * d.length / corpus.avgLen));
    }
    if (score > 0) hits.push({ docId: d.doc.id, title: d.doc.title, score: +score.toFixed(3) });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, max);
}

function vec(corpus: Corpus, text: string): Map<string, number> {
  const v = new Map<string, number>();
  for (const t of tokenize(text)) if (!t.stop) v.set(t.norm, (v.get(t.norm) ?? 0) + corpus.idf(t.norm));
  return v;
}
function cosine(a: Map<string, number>, b: Map<string, number>): number {
  let dot = 0, na = 0, nb = 0;
  for (const [k, x] of a) { na += x * x; const y = b.get(k); if (y) dot += x * y; }
  for (const y of b.values()) nb += y * y;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/** [tool_3 match] r3 + r7 → r8: passages (2-sentence windows) of the hit documents that best match the focus. */
export function tool3_match(corpus: Corpus, focus: Highlight[], hits: DocHit[], max = 24): Passage[] {
  const qv = vec(corpus, focus.map((h) => h.text).join(' '));
  const out: Passage[] = [];
  for (const h of hits) {
    const d = corpus.docs.get(h.docId);
    if (!d) continue;
    for (let i = 0; i < d.sentences.length; i += 1) {
      const win = d.sentences.slice(i, i + 2);
      const start = win[0].start, end = win[win.length - 1].end;
      const text = d.doc.text.slice(start, end);
      const sim = cosine(qv, vec(corpus, text));
      // skip passages that are literally a focus highlight
      if (focus.some((f) => f.docId === d.doc.id && f.start <= start && f.end >= end)) continue;
      if (sim > 0) out.push({ id: `${d.doc.id}:${i}`, docId: d.doc.id, title: d.doc.title, start, end, text, score: +(sim * (0.5 + h.score / (hits[0].score || 1))).toFixed(4) });
    }
  }
  out.sort((a, b) => b.score - a.score);
  // avoid overlapping windows from the same document
  const picked: Passage[] = [];
  for (const p of out) {
    if (picked.length >= max) break;
    if (picked.some((x) => x.docId === p.docId && x.start < p.end && p.start < x.end)) continue;
    picked.push(p);
  }
  return picked;
}

/** [tool_4 extract] r8 → r9: concept candidates (1–3 word phrases) from the passages. */
export function tool4_extract(corpus: Corpus, passages: Passage[], max = 50): Concept[] {
  const acc = new Map<string, { freq: number; docs: Set<string>; ps: Set<string> }>();
  for (const p of passages) for (const ph of phrases(p.text)) {
    const e = acc.get(ph.key) ?? { freq: 0, docs: new Set<string>(), ps: new Set<string>() };
    e.freq++; e.docs.add(p.docId); e.ps.add(p.id);
    acc.set(ph.key, e);
  }
  const ranked = [...acc.entries()]
    .filter(([k, e]) => k.length > 3 && (e.freq > 1 || k.includes(' ')))
    .map(([k, e]) => ({ k, e, s: e.freq * corpus.idf(k) * (k.includes(' ') ? 1.5 : 1) }))
    .sort((a, b) => b.s - a.s);
  const out: Concept[] = [];
  for (const { k, e } of ranked) {
    if (out.length >= max) break;
    // drop sub-phrases of an already chosen phrase with the same support
    if (out.some((o) => o.id.includes(k) && o.freq >= e.freq)) continue;
    out.push({ id: k, concept: corpus.display(k), freq: e.freq, docIds: [...e.docs], passageIds: [...e.ps] });
  }
  return out;
}

/** [tool_5 select] r9 + r10 → r11 + r12: keep the most relevant concepts. */
export function tool5_select(concepts: Concept[], scores: ConceptScore[], max = 18, threshold = 0.45, min = 6) {
  const s = new Map(scores.map((x) => [x.id, x.score]));
  const ranked = concepts.map((c) => ({ c, score: s.get(c.id) ?? 0 })).sort((a, b) => b.score - a.score);
  let keep = ranked.filter((r) => r.score >= threshold).slice(0, max);
  if (keep.length < min) keep = ranked.slice(0, min);
  return {
    r11_topConcepts: keep.map((r) => r.c),
    r12_topScores: keep.map((r) => ({ id: r.c.id, score: r.score })),
  };
}

/** Greedy modularity (local moving), deterministic. Returns node → community index. */
export function communities(ids: string[], edges: GraphEdge[]): Map<string, number> {
  const adj = new Map<string, Map<string, number>>(ids.map((i) => [i, new Map()]));
  let m2 = 0;
  for (const e of edges) {
    adj.get(e.source)?.set(e.target, e.weight);
    adj.get(e.target)?.set(e.source, e.weight);
    m2 += 2 * e.weight;
  }
  const deg = new Map(ids.map((i) => [i, [...adj.get(i)!.values()].reduce((a, b) => a + b, 0)]));
  const comm = new Map(ids.map((id, i) => [id, i]));
  const tot = new Map(ids.map((id, i) => [i, deg.get(id)!]));
  if (m2 === 0) return comm;
  for (let pass = 0; pass < 20; pass++) {
    let moved = false;
    for (const id of ids) {
      const cur = comm.get(id)!, k = deg.get(id)!;
      tot.set(cur, tot.get(cur)! - k);
      const links = new Map<number, number>();
      for (const [nb, w] of adj.get(id)!) links.set(comm.get(nb)!, (links.get(comm.get(nb)!) ?? 0) + w);
      let best = cur, bestGain = (links.get(cur) ?? 0) - (tot.get(cur)! * k) / m2;
      for (const [c, w] of links) {
        const gain = w - (tot.get(c)! * k) / m2;
        if (gain > bestGain + 1e-9) { best = c; bestGain = gain; }
      }
      tot.set(best, tot.get(best)! + k);
      if (best !== cur) { comm.set(id, best); moved = true; }
    }
    if (!moved) break;
  }
  // renumber 0..n by size
  const groups = new Map<number, string[]>();
  for (const [id, c] of comm) groups.set(c, [...(groups.get(c) ?? []), id]);
  const order = [...groups.values()].sort((a, b) => b.length - a.length);
  const out = new Map<string, number>();
  order.forEach((g, i) => g.forEach((id) => out.set(id, i)));
  return out;
}

/** [tool_5 compose] r11 + r12 → r13_1: concept graph with co-occurrence links and clusters. */
export function tool5_compose(corpus: Corpus, concepts: Concept[], scores: ConceptScore[], focus: Highlight[]): ConceptMap {
  const s = new Map(scores.map((x) => [x.id, x.score]));
  const sentences = corpus.allSentences();
  const edges: GraphEdge[] = [];
  for (let i = 0; i < concepts.length; i++) for (let j = i + 1; j < concepts.length; j++) {
    const a = concepts[i], b = concepts[j];
    const shared = a.passageIds.filter((p) => b.passageIds.includes(p)).length;
    const sent = sentences.filter((x) => x.keys.has(a.id) && x.keys.has(b.id)).length;
    const w = shared + sent;
    if (w > 0) edges.push({ source: a.id, target: b.id, weight: w });
  }
  const comm = communities(concepts.map((c) => c.id), edges);
  // merge singleton clusters into a shared "other" cluster to keep labels meaningful
  const sizes = new Map<number, number>();
  for (const c of comm.values()) sizes.set(c, (sizes.get(c) ?? 0) + 1);
  const big = [...sizes.entries()].filter(([, n]) => n > 1).map(([c]) => c).sort((a, b) => a - b);
  const remap = new Map<number, number>(big.map((c, i) => [c, i]));
  const other = big.length;
  const nodes = concepts.map((c) => {
    const k = comm.get(c.id)!;
    return { id: c.id, label: c.concept, weight: s.get(c.id) ?? 0, cluster: remap.get(k) ?? other };
  });
  const clusterIds = [...new Set(nodes.map((n) => n.cluster))].sort((a, b) => a - b);
  return {
    nodes,
    edges,
    clusters: clusterIds.map((c) => ({ cluster: c, label: null, nodeIds: nodes.filter((n) => n.cluster === c).map((n) => n.id) })),
    focusHighlightIds: focus.map((f) => f.id),
  };
}

/** [tool_5 compose] r13_1 + r14 → r13_2: attach the generated labels to the map. */
export function tool5_composeLabels(graph: ConceptMap, labels: ClusterLabel[]): ConceptMap {
  const m = new Map(labels.map((l) => [l.cluster, l.label]));
  return { ...graph, clusters: graph.clusters.map((c) => ({ ...c, label: m.get(c.cluster) ?? null })) };
}

export type Progress = (stage: string, data: unknown) => void;

/** Run process 2 end-to-end, reporting each representation as it is produced. */
export async function explore(corpus: Corpus, focus: Highlight[], progress: Progress = () => {}): Promise<ExplorationTrace> {
  const r4 = extractTerms(corpus, focus); progress('r4_terms', r4);
  if (r4.length === 0) throw new Error('The highlights contain no terms that occur in the corpus.');
  const r5 = tool1_execute(corpus, r4); progress('r5_termGraph', r5);
  const r6 = await model1_translate(focus, r5); progress('r6_nodeWeights', r6);
  const r7 = tool2_execute(corpus, r6); progress('r7_docHits', r7);
  const r8 = tool3_match(corpus, focus, r7); progress('r8_passages', r8);
  const r9 = tool4_extract(corpus, r8); progress('r9_concepts', r9);
  if (r9.length === 0) throw new Error('No concept candidates found in the matched passages.');
  const r10 = await model2_translate(focus, r9); progress('r10_conceptScores', r10);
  const { r11_topConcepts, r12_topScores } = tool5_select(r9, r10); progress('r11_topConcepts', r11_topConcepts);
  const r13_1 = tool5_compose(corpus, r11_topConcepts, r12_topScores, focus); progress('r13_1_conceptGraph', r13_1);
  const r14 = await model3_generate(r13_1); progress('r14_labels', r14);
  const r13_2 = tool5_composeLabels(r13_1, r14); progress('r13_2_conceptMap', r13_2);
  return {
    r3_focus: focus, r4_terms: r4, r5_termGraph: r5, r6_nodeWeights: r6, r7_docHits: r7, r8_passages: r8,
    r9_concepts: r9, r10_conceptScores: r10, r11_topConcepts, r12_topScores, r13_1_conceptGraph: r13_1,
    r14_labels: r14, r13_2_conceptMap: r13_2,
  };
}
