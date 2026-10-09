// tool_1: semantic network construction and retrieval pipeline (deterministic).
import { cosine } from "../../shared/axes.ts";
import type { Car, FeedbackRecord, KanseiCandidate, SemanticNetwork } from "../../shared/types.ts";

/** Generic evaluative words that carry no specific appearance impression. */
export const STOPLIST = new Set(["good", "nice", "bad", "great", "fine", "ok", "okay", "cool", "best", "better", "awesome", "amazing", "terrible", "big", "small", "little"]);

/** Aggregate per-record words into candidates (kansei_words_1). */
export function aggregateCandidates(recordWords: Record<string, string[]>, feedback: FeedbackRecord[]): KanseiCandidate[] {
  const byId = new Map(feedback.map((f) => [f.id, f]));
  const m = new Map<string, { count: number; cars: Set<string> }>();
  for (const [rid, words] of Object.entries(recordWords)) {
    const car = byId.get(rid)?.carId;
    for (const w of new Set(words)) {
      const e = m.get(w) ?? { count: 0, cars: new Set<string>() };
      e.count++;
      if (car) e.cars.add(car);
      m.set(w, e);
    }
  }
  return [...m.entries()]
    .map(([word, e]) => ({ word, count: e.count, carIds: [...e.cars], keep: true }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word));
}

/** P1 [tool_1 select]: kansei_words_1 → kansei_words_2 (frequency + stoplist filter) */
export function tool1FilterWords(cands: KanseiCandidate[], minCount: number): KanseiCandidate[] {
  return cands.filter((c) => c.count >= minCount && !STOPLIST.has(c.word) && c.word.length >= 3);
}

/** Apply model_1's synonym groups to candidates (kansei_words_2 → kansei_words_3). */
export function applyGroups(cands: KanseiCandidate[], groups: { canonical: string; members: string[] }[]): KanseiCandidate[] {
  const byWord = new Map(cands.map((c) => [c.word, c]));
  const out = new Map<string, KanseiCandidate>();
  for (const g of groups) {
    const members = g.members.map((m) => byWord.get(m)).filter((x): x is KanseiCandidate => !!x);
    if (!members.length) continue;
    const prev = out.get(g.canonical);
    const cars = new Set([...(prev?.carIds ?? []), ...members.flatMap((m) => m.carIds)]);
    out.set(g.canonical, {
      word: g.canonical,
      count: (prev?.count ?? 0) + members.reduce((s, m) => s + m.count, 0),
      carIds: [...cars],
      mergedFrom: [...new Set([...(prev?.mergedFrom ?? []), ...members.map((m) => m.word)])],
      keep: true,
    });
  }
  return [...out.values()].sort((a, b) => b.count - a.count);
}

/**
 * P1 [tool_1 compose]: kansei_words_4 + automotive_feedback + car_images → semantic_network.
 * word–car weight: share of a car's reviews mentioning the word (via merged members).
 * word–word weight: blend of review co-occurrence (Jaccard) and embedding cosine.
 */
export function tool1BuildNetwork(
  kept: KanseiCandidate[],
  recordWords: Record<string, string[]>,
  feedback: FeedbackRecord[],
  cars: Car[],
  embeddings: Record<string, number[]>,
): SemanticNetwork {
  const canon = new Map<string, string>();
  for (const k of kept) for (const m of k.mergedFrom ?? [k.word]) canon.set(m, k.word);
  for (const k of kept) canon.set(k.word, k.word);

  const recCanon = new Map<string, Set<string>>();
  for (const [rid, ws] of Object.entries(recordWords)) {
    recCanon.set(rid, new Set(ws.map((w) => canon.get(w)).filter((x): x is string => !!x)));
  }
  const recsPerCar = new Map<string, string[]>();
  for (const f of feedback) recsPerCar.set(f.carId, [...(recsPerCar.get(f.carId) ?? []), f.id]);

  const wordCar: SemanticNetwork["wordCar"] = [];
  for (const k of kept)
    for (const car of cars) {
      const recs = recsPerCar.get(car.id) ?? [];
      const hits = recs.filter((r) => recCanon.get(r)?.has(k.word)).length;
      if (hits) wordCar.push({ word: k.word, carId: car.id, weight: hits / recs.length });
    }

  const docs = new Map<string, Set<string>>();
  for (const [rid, ws] of recCanon) for (const w of ws) docs.set(w, (docs.get(w) ?? new Set()).add(rid));
  const wordWord: SemanticNetwork["wordWord"] = [];
  for (let i = 0; i < kept.length; i++)
    for (let j = i + 1; j < kept.length; j++) {
      const a = kept[i].word,
        b = kept[j].word;
      const da = docs.get(a) ?? new Set(),
        db = docs.get(b) ?? new Set();
      const inter = [...da].filter((x) => db.has(x)).length;
      const jac = inter / Math.max(1, new Set([...da, ...db]).size);
      const cos = embeddings[a] && embeddings[b] ? cosine(embeddings[a], embeddings[b]) : 0;
      const weight = 0.5 * jac + 0.5 * Math.max(0, (cos - 0.5) / 0.5);
      if (weight > 0.25) wordWord.push({ a, b, weight: +weight.toFixed(3) });
    }

  return {
    words: kept.map((k) => ({ word: k.word, count: k.count, embedding: embeddings[k.word] ?? [] })),
    cars,
    wordCar,
    wordWord,
    builtAt: new Date().toISOString(),
  };
}

/** P2 [tool_1 match]: focus_embedding → related_words (embedding + graph neighbours) */
export function tool1RelatedWords(net: SemanticNetwork, focusWord: string, focusVec: number[], k = 8): { word: string; score: number }[] {
  const edge = new Map<string, number>();
  for (const e of net.wordWord) {
    if (e.a === focusWord) edge.set(e.b, e.weight);
    if (e.b === focusWord) edge.set(e.a, e.weight);
  }
  return net.words
    .filter((w) => w.word !== focusWord)
    .map((w) => ({ word: w.word, score: +(0.7 * cosine(focusVec, w.embedding) + 0.3 * (edge.get(w.word) ?? 0)).toFixed(3) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}

/**
 * P3 [tool_1 match]: kansei_path + semantic_network + car_images → recommended_images.
 * Later words in the path weigh more; words not in the network map to their nearest network words.
 */
export function tool1RecommendCars(net: SemanticNetwork, path: string[], pathVecs: Record<string, number[]>, k = 6): { carId: string; score: number }[] {
  const score = new Map<string, number>();
  path.forEach((w, i) => {
    const pw = 0.5 + 0.5 * ((i + 1) / path.length);
    const inNet = net.words.find((x) => x.word === w);
    const matches = inNet
      ? [{ word: w, sim: 1 }]
      : net.words
          .map((x) => ({ word: x.word, sim: pathVecs[w] ? cosine(pathVecs[w], x.embedding) : 0 }))
          .sort((a, b) => b.sim - a.sim)
          .slice(0, 3);
    for (const m of matches)
      for (const e of net.wordCar.filter((e) => e.word === m.word)) score.set(e.carId, (score.get(e.carId) ?? 0) + pw * m.sim * e.weight);
  });
  return [...score.entries()]
    .map(([carId, s]) => ({ carId, score: +s.toFixed(3) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
