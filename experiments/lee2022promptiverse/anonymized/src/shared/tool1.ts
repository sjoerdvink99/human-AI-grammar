// tool_1: deterministic graph operations (compose, match, modify).
import type {
  ConceptGraph,
  ConceptSelection,
  Concepts,
  GraphEdge,
  LinkCandidate,
  Relation,
  SourceDoc,
  Suggestion,
} from "./types";

export const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function slug(label: string): string {
  return norm(label).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "n";
}

function uniqueId(base: string, taken: Set<string>): string {
  let id = base;
  let i = 2;
  while (taken.has(id)) id = `${base}-${i++}`;
  return id;
}

export function findNodeByLabel(g: ConceptGraph, label: string) {
  const k = norm(label);
  return g.nodes.find((n) => norm(n.label) === k);
}

// ---------- process 1: [tool_1 compose]  r3 + r4* -> r5 ----------
/** Seed the user's map with the selected concepts and every r3 edge between them. */
export function composeMap(r3: ConceptGraph, r4: ConceptSelection): ConceptGraph {
  const chosen = new Set(r4.map(norm));
  const nodes: ConceptGraph["nodes"] = [];
  const taken = new Set<string>();
  const idMap = new Map<string, string>(); // r3 id -> r5 id
  for (const label of r4) {
    const ref = findNodeByLabel(r3, label);
    const id = uniqueId(slug(label), taken);
    taken.add(id);
    nodes.push({ id, label: ref?.label ?? label });
    if (ref) idMap.set(ref.id, id);
  }
  const edges: GraphEdge[] = [];
  for (const e of r3.edges) {
    const s = idMap.get(e.source);
    const t = idMap.get(e.target);
    if (!s || !t) continue;
    const sl = r3.nodes.find((n) => n.id === e.source)!.label;
    const tl = r3.nodes.find((n) => n.id === e.target)!.label;
    if (!chosen.has(norm(sl)) || !chosen.has(norm(tl))) continue;
    edges.push({ id: `e-${s}-${t}-${edges.length}`, source: s, target: t, relation: e.relation });
  }
  return { nodes, edges };
}

// ---------- process 2: [tool_1 match]  r2* + r5 -> r6* ----------
const STOP = new Set(["the", "a", "an", "of", "and", "or", "in", "on", "to", "for", "with", "by", "is"]);
const words = (s: string) => norm(s).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));

/**
 * Concepts from r2 that are not yet in the map, ranked by word overlap with map labels,
 * then by extraction order (the model lists the most central concepts first).
 */
export function matchSuggestions(r2: Concepts, r5: ConceptGraph): Suggestion[] {
  const inMap = new Set(r5.nodes.map((n) => norm(n.label)));
  const mapWords = r5.nodes.map((n) => ({ label: n.label, w: new Set(words(n.label)) }));
  const out: (Suggestion & { order: number })[] = [];
  r2.forEach((concept, order) => {
    if (inMap.has(norm(concept))) return;
    const cw = words(concept);
    const overlapsWith = mapWords.filter((m) => cw.some((w) => m.w.has(w))).map((m) => m.label);
    out.push({ concept, score: overlapsWith.length, overlapsWith, order });
  });
  out.sort((a, b) => b.score - a.score || a.order - b.order);
  return out.map(({ order: _o, ...s }) => s);
}

// ---------- process 2: [tool_1 modify]  r7 -> r5 ----------
export function addConcept(r5: ConceptGraph, r7: string): ConceptGraph {
  if (findNodeByLabel(r5, r7)) return r5;
  const id = uniqueId(slug(r7), new Set(r5.nodes.map((n) => n.id)));
  return { nodes: [...r5.nodes, { id, label: r7.trim() }], edges: r5.edges };
}

// ---------- process 3: [tool_1 match]  r1 + r3 + r5 + r8 -> r9* ----------
export function splitSentences(text: SourceDoc): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Candidate link targets for the selected map node r8:
 * neighbours of the same concept in the reference graph r3, concepts co-mentioned with it in a
 * sentence of r1, and the other map nodes. Pairs already linked in r5 are excluded.
 */
export function matchLinkTargets(
  r1: SourceDoc,
  r3: ConceptGraph,
  r5: ConceptGraph,
  r8: string,
): LinkCandidate[] {
  const src = r5.nodes.find((n) => n.id === r8);
  if (!src) return [];
  const sentences = splitSentences(r1).map(norm);
  const mentions = (label: string) => {
    const k = norm(label);
    return new Set(sentences.flatMap((s, i) => (s.includes(k) ? [i] : [])));
  };
  const srcMentions = mentions(src.label);
  const linked = new Set(
    r5.edges
      .filter((e) => e.source === src.id || e.target === src.id)
      .map((e) => (e.source === src.id ? e.target : e.source)),
  );

  const refSrc = findNodeByLabel(r3, src.label);
  const refRel = new Map<string, Relation>(); // norm(label) -> relation
  if (refSrc) {
    for (const e of r3.edges) {
      if (e.source === refSrc.id) {
        const t = r3.nodes.find((n) => n.id === e.target);
        if (t) refRel.set(norm(t.label), e.relation);
      } else if (e.target === refSrc.id) {
        const s = r3.nodes.find((n) => n.id === e.source);
        if (s && !refRel.has(norm(s.label))) refRel.set(norm(s.label), e.relation);
      }
    }
  }

  const labels = new Map<string, string>(); // norm -> display
  for (const n of r5.nodes) labels.set(norm(n.label), n.label);
  for (const n of r3.nodes) if (!labels.has(norm(n.label))) labels.set(norm(n.label), n.label);

  const out: LinkCandidate[] = [];
  for (const [k, label] of labels) {
    if (k === norm(src.label)) continue;
    const mapNode = findNodeByLabel(r5, label);
    if (mapNode && linked.has(mapNode.id)) continue;
    let co = 0;
    for (const i of mentions(label)) if (srcMentions.has(i)) co++;
    const rel = refRel.get(k);
    const score = (rel ? 10 : 0) + co * 2 + (mapNode ? 1 : 0);
    if (score === 0) continue; // unrelated r3-only concept
    out.push({
      sourceId: src.id,
      sourceLabel: src.label,
      targetLabel: label,
      targetId: mapNode?.id,
      inMap: !!mapNode,
      referenceRelation: rel,
      cooccurrences: co,
      score,
    });
  }
  out.sort((a, b) => b.score - a.score || a.targetLabel.localeCompare(b.targetLabel));
  return out;
}

// ---------- process 3: [tool_1 modify]  r10 + r12 + r13 -> r5 ----------
export function addLink(
  r5: ConceptGraph,
  r10: LinkCandidate,
  r12: Relation,
  r13: string,
): ConceptGraph {
  let g = r5;
  let targetId = r10.targetId;
  if (!targetId || !g.nodes.some((n) => n.id === targetId)) {
    g = addConcept(g, r10.targetLabel);
    targetId = findNodeByLabel(g, r10.targetLabel)!.id;
  }
  const taken = new Set(g.edges.map((e) => e.id));
  const id = uniqueId(`e-${r10.sourceId}-${targetId}`, taken);
  return {
    nodes: g.nodes,
    edges: [...g.edges, { id, source: r10.sourceId, target: targetId, relation: r12, proposition: r13 }],
  };
}
