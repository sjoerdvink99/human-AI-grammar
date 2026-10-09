// tool_5: quality monitoring and rule-based recommendation of corrective concept edits.
import type { ConceptNode, QualityScore, Recommendation, Region, Topic, WordPositions } from '../../shared/types.ts';
import { allWords, descendants, rootOf, wordOwner } from './concepts.ts';
import type { Embeddings } from './embeddings.ts';
import { centroidOf } from './expand.ts';
import { cosine, kmeans, type Vec } from './linalg.ts';
import type { TextIndex } from './text.ts';

const r3 = (x: number) => Math.round(x * 1000) / 1000;

function meanSd(xs: number[]) {
  const m = xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
  const sd = Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, xs.length));
  return { m, sd };
}

export interface QualityContext {
  nodes: ConceptNode[];
  topics: Topic[];
  emb: Embeddings;
  scores: Record<string, number>;
  index: TextIndex;
}

interface WordFit {
  word: string;
  ownerId: string;
  own: number;
  bestOtherId: string | null;
  bestOther: number;
}

interface Evaluation {
  scores: QualityScore[];
  cohesion: Map<string, number>;
  centroids: Map<string, Vec | null>;
  fits: WordFit[];
  topicMix: Map<string, Map<string, number>>; // topic -> root concept -> share of keywords
}

function related(nodes: ConceptNode[], a: string, b: string): boolean {
  if (a === b) return true;
  const isAnc = (x: string, y: string) => descendants(nodes, x).some((d) => d.id === y);
  return isAnc(a, b) || isAnc(b, a);
}

/** Topic coherence: average NPMI of top keyword pairs over document co-occurrence. */
function topicCoherence(t: Topic, index: TextIndex): number {
  const kws = t.keywords.slice(0, 6);
  const docsWith = (w: string) => {
    const s = new Set<string>();
    for (const [d, c] of index.tf) if (c.has(w)) s.add(d);
    return s;
  };
  const sets = kws.map(docsWith);
  let total = 0;
  let pairs = 0;
  for (let i = 0; i < kws.length; i++)
    for (let j = i + 1; j < kws.length; j++) {
      const a = sets[i].size / index.N;
      const b = sets[j].size / index.N;
      let both = 0;
      for (const d of sets[i]) if (sets[j].has(d)) both++;
      const ab = both / index.N;
      pairs++;
      if (!a || !b) continue;
      if (!ab) {
        total += -1;
        continue;
      }
      const pmi = Math.log(ab / (a * b));
      total += ab === 1 ? 1 : pmi / -Math.log(ab);
    }
  return pairs ? total / pairs : 0;
}

/** tool_5 evaluate: concept_hierarchy + topic_hierarchy → quality_scores. */
export function evaluateQuality(ctx: QualityContext): Evaluation {
  const { nodes, topics, emb, scores, index } = ctx;
  const out: QualityScore[] = [];
  const centroids = new Map<string, Vec | null>();
  const cohesion = new Map<string, number>();
  for (const n of nodes) {
    const ws = allWords(nodes, n.id);
    const c = centroidOf(ws, emb);
    centroids.set(n.id, c);
    const sims = ws.map((w) => (c && emb.get(w) ? cosine(emb.get(w)!, c) : 0));
    const coh = sims.reduce((s, x) => s + x, 0) / Math.max(1, sims.length);
    cohesion.set(n.id, coh);
    out.push({ kind: 'concept', id: n.id, label: n.name, metric: 'cohesion', value: r3(coh) });
    out.push({ kind: 'concept', id: n.id, label: n.name, metric: 'size', value: ws.length });
    const desc = ws.reduce((s, w) => s + (scores[w] ?? 0), 0) / Math.max(1, ws.length);
    out.push({ kind: 'concept', id: n.id, label: n.name, metric: 'descriptiveness', value: r3(desc) });
  }
  // word fit: similarity to own concept vs best unrelated concept (leaf-level centroids of the word's own node)
  const fits: WordFit[] = [];
  const owner = wordOwner(nodes);
  for (const [word, o] of owner) {
    const v = emb.get(word);
    if (!v) continue;
    const own = centroids.get(o.id) ? cosine(v, centroids.get(o.id)!) : 0;
    let bestOther = -Infinity;
    let bestOtherId: string | null = null;
    for (const n of nodes) {
      if (related(nodes, n.id, o.id) || !n.words.length) continue;
      const c = centroids.get(n.id);
      if (!c) continue;
      const s = cosine(v, c);
      if (s > bestOther) {
        bestOther = s;
        bestOtherId = n.id;
      }
    }
    fits.push({ word, ownerId: o.id, own, bestOtherId, bestOther });
    out.push({ kind: 'word', id: word, label: word, metric: 'fit', value: r3(own - (bestOtherId ? bestOther : 0)) });
  }
  // topics: coherence and concept mix
  const topicMix = new Map<string, Map<string, number>>();
  for (const t of topics) {
    out.push({ kind: 'topic', id: t.id, label: t.label, metric: 'coherence', value: r3(topicCoherence(t, index)) });
    const mix = new Map<string, number>();
    let assigned = 0;
    for (const k of t.keywords) {
      const o = owner.get(k);
      if (!o) continue;
      const root = rootOf(nodes, o.id)!;
      mix.set(root.id, (mix.get(root.id) ?? 0) + 1);
      assigned++;
    }
    for (const [k, v] of mix) mix.set(k, v / Math.max(1, assigned));
    topicMix.set(t.id, mix);
    const purity = mix.size ? Math.max(...mix.values()) : 0;
    out.push({ kind: 'topic', id: t.id, label: t.label, metric: 'concept purity', value: r3(purity) });
  }
  return { scores: out, cohesion, centroids, fits, topicMix };
}

/** tool_5 assign: quality_scores → ranked recommendations. */
export function recommend(ctx: QualityContext, ev: Evaluation): Recommendation[] {
  const { nodes, emb, scores } = ctx;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const name = (id: string) => byId.get(id)?.name ?? id;
  const recs: Recommendation[] = [];

  // Rule 1 — misplaced words → reassign (bundled per source/target pair)
  const groups = new Map<string, { words: string[]; gap: number }>();
  for (const f of ev.fits) {
    if (!f.bestOtherId) continue;
    const gap = f.bestOther - f.own;
    if (gap > 0.04) {
      const key = `${f.ownerId}>${f.bestOtherId}`;
      const g = groups.get(key) ?? { words: [], gap: 0 };
      g.words.push(f.word);
      g.gap = Math.max(g.gap, gap);
      groups.set(key, g);
    }
  }
  for (const [key, g] of groups) {
    const [from, to] = key.split('>');
    const words = g.words.slice(0, 6);
    recs.push({
      id: `reassign:${[...words].sort().join(',')}:${to}`,
      edit: { action: 'reassign', words, targetId: to },
      title: `Move ${words.map((w) => `“${w}”`).join(', ')} from ${name(from)} to ${name(to)}`,
      reason: `These words are closer in meaning to ${name(to)} than to their current concept ${name(from)}.`,
      severity: r3(0.3 + g.gap * 2),
    });
  }

  // Rule 2 — weak, non-descriptive words → remove
  const weak = new Map<string, string[]>();
  for (const f of ev.fits) {
    if ((scores[f.word] ?? 0) < 0.22 && f.own < 0.35) {
      weak.set(f.ownerId, [...(weak.get(f.ownerId) ?? []), f.word]);
    }
  }
  for (const [id, ws] of weak) {
    const words = ws.slice(0, 6);
    recs.push({
      id: `remove:${[...words].sort().join(',')}`,
      edit: { action: 'remove', words },
      title: `Remove ${words.map((w) => `“${w}”`).join(', ')} from ${name(id)}`,
      reason: 'These words are rarely descriptive in the corpus and fit their concept weakly.',
      severity: r3(0.25 + (0.22 - Math.min(...words.map((w) => scores[w] ?? 0)))),
    });
  }

  // Rule 3 — near-duplicate sibling concepts → merge (lower threshold when topics mix them)
  const pairSims: { a: string; b: string; s: number }[] = [];
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i];
      const b = nodes[j];
      if (a.parentId !== b.parentId) continue;
      const ca = ev.centroids.get(a.id);
      const cb = ev.centroids.get(b.id);
      if (!ca || !cb) continue;
      pairSims.push({ a: a.id, b: b.id, s: cosine(ca, cb) });
    }
  // statistics over top-level pairs; sub-concept siblings are expected to be similar and need a higher bar
  const { m, sd } = meanSd(pairSims.filter((p) => byId.get(p.a)!.parentId === null).map((p) => p.s));
  for (const p of pairSims) {
    const mixed = [...ev.topicMix.values()].some((mix) => (mix.get(p.a) ?? 0) >= 0.3 && (mix.get(p.b) ?? 0) >= 0.3);
    const isChild = byId.get(p.a)!.parentId !== null;
    const threshold = isChild ? 0.82 : Math.max(0.45, m + (mixed ? 1 : 1.8) * sd);
    if (p.s < threshold) continue;
    const a = byId.get(p.a)!;
    const b = byId.get(p.b)!;
    const big = allWords(nodes, a.id).length >= allWords(nodes, b.id).length ? a : b;
    const small = big === a ? b : a;
    recs.push({
      id: `merge:${[a.id, b.id].sort().join(',')}`,
      edit: { action: 'merge', words: allWords(nodes, small.id), targetId: big.id, conceptIds: [big.id, small.id] },
      title: `Merge ${small.name} into ${big.name}`,
      reason: `The two concepts are semantically very similar (similarity ${p.s.toFixed(2)})${mixed ? ' and topics mix their words' : ''}.`,
      severity: r3(0.2 + (p.s - m) + (mixed ? 0.2 : 0)),
    });
  }

  // Rule 4 — incoherent large concepts → split off a sub-concept
  const cohVals = nodes.filter((n) => n.words.length >= 10).map((n) => ev.cohesion.get(n.id) ?? 0);
  const coh = meanSd(cohVals);
  for (const n of nodes) {
    const ws = n.words.filter((w) => emb.has(w));
    if (ws.length < 10) continue;
    const c = ev.cohesion.get(n.id) ?? 0;
    if (c >= coh.m - 0.5 * coh.sd && c >= 0.3) continue;
    const assign = kmeans(ws.map((w) => emb.get(w)!), 2, 17);
    const parts = [0, 1].map((g) => ws.filter((_, i) => assign[i] === g));
    const smaller = parts[0].length <= parts[1].length ? parts[0] : parts[1];
    if (smaller.length < 3) continue;
    recs.push({
      id: `demote:${[...smaller].sort().join(',')}`,
      edit: { action: 'demote', words: smaller },
      title: `Split ${n.name}: make ${smaller.slice(0, 4).map((w) => `“${w}”`).join(', ')}${smaller.length > 4 ? '…' : ''} a sub-concept`,
      reason: `${n.name} is less cohesive (${c.toFixed(2)}) than most concepts; its words form two groups.`,
      severity: r3(0.25 + Math.max(0, coh.m - c)),
    });
  }

  // Rule 5 — tiny concepts → place under the most similar concept
  for (const n of nodes) {
    const ws = allWords(nodes, n.id);
    if (ws.length >= 3 || nodes.length < 2) continue;
    const c = ev.centroids.get(n.id);
    let best: ConceptNode | null = null;
    let bs = -Infinity;
    for (const o of nodes) {
      if (related(nodes, o.id, n.id) || !c) continue;
      const oc = ev.centroids.get(o.id);
      if (!oc) continue;
      const s = cosine(c, oc);
      if (s > bs) {
        bs = s;
        best = o;
      }
    }
    if (!best || !n.words.length) continue;
    recs.push({
      id: `demote:${n.id}:${best.id}`,
      edit: { action: 'demote', words: n.words, targetId: best.id },
      title: `Make ${n.name} a sub-concept of ${best.name}`,
      reason: `${n.name} has only ${ws.length} word(s); it is closest to ${best.name}.`,
      severity: 0.35,
    });
  }

  return recs.sort((a, b) => b.severity - a.severity || a.id.localeCompare(b.id));
}

/** tool_5 select: the next recommendation not yet skipped, and the canvas region it affects. */
export function nextRecommendation(
  recs: Recommendation[],
  skipped: Set<string>,
  nodes: ConceptNode[],
  positions: WordPositions,
): { recommendation: Recommendation | null; targetRegion: Region | null; remaining: number } {
  const open = recs.filter((r) => !skipped.has(r.id));
  const rec = open[0] ?? null;
  if (!rec) return { recommendation: null, targetRegion: null, remaining: 0 };
  return { recommendation: rec, targetRegion: targetRegion(rec, nodes, positions), remaining: open.length };
}

export function targetRegion(rec: Recommendation, nodes: ConceptNode[], positions: WordPositions): Region | null {
  const ws = new Set(rec.edit.words);
  if (rec.edit.targetId) allWords(nodes, rec.edit.targetId).forEach((w) => ws.add(w));
  const pts = [...ws].map((w) => positions[w]).filter(Boolean);
  if (!pts.length) return null;
  const pad = 0.05;
  return {
    x0: Math.min(...pts.map((p) => p.x)) - pad,
    y0: Math.min(...pts.map((p) => p.y)) - pad,
    x1: Math.max(...pts.map((p) => p.x)) + pad,
    y1: Math.max(...pts.map((p) => p.y)) + pad,
  };
}
