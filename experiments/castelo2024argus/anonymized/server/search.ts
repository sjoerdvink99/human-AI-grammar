// Process 2 tool steps: tool execute (r7 + labels -> r8) and tool execute (r8 + r9 -> r10*).
import { CATALOG } from "./catalog.ts";
import type {
  AttributeLabel,
  Collection,
  Concept,
  Query,
  Ranking,
  SearchResult,
  TopicLabel,
} from "../shared/types.ts";

const STOP = new Set(["the", "a", "an", "of", "in", "on", "and", "or", "to", "is", "are", "for", "how", "what", "did", "does", "has", "have", "with", "by", "at", "from", "per", "new", "hour", "day", "near", "after", "before", "since", "vs", "get", "worse", "better", "about", "more", "less", "there", "this", "that", "level", "levels"]);

/** tool execute #1: r7 + r2 + r3* + r4* + r5 -> r8 */
export function buildQuery(
  collection: Collection,
  materialText: string,
  concepts: Concept[],
  attributes: AttributeLabel[],
  topic: TopicLabel | null,
): Query {
  const variables = new Set<string>();
  const places = new Set<string>();
  const years = new Set<number>();
  const keywords = new Set<string>();
  for (const a of attributes) {
    const [k, v] = a.attribute.split(":");
    if (k === "variable") variables.add(v);
    else if (k === "place") places.add(v);
    else if (k === "year") years.add(Number(v));
    else if (k === "tag") keywords.add(v);
  }
  for (const c of concepts) {
    for (const m of `${c.term} ${c.evidence}`.matchAll(/\b(20[12]\d)\b/g)) years.add(Number(m[1]));
    if (c.kind === "subject" || c.kind === "measure")
      for (const w of c.term.toLowerCase().split(/[^a-z0-9.]+/)) if (w.length > 2 && !STOP.has(w)) keywords.add(w);
  }
  for (const m of materialText.matchAll(/\b(20[12]\d)\b/g)) years.add(Number(m[1]));
  return {
    collection,
    topic: topic?.topic ?? null,
    variables: [...variables],
    places: [...places],
    years: [...years].sort(),
    keywords: [...keywords].slice(0, 15),
  };
}

/** tool execute #2: r8 + r9 -> r10* */
export function runSearch(query: Query, ranking: Ranking): SearchResult[] {
  const results: SearchResult[] = [];
  for (const d of CATALOG) {
    if (query.collection !== "All" && d.collection !== query.collection) continue;
    const reasons: string[] = [];
    let score = 0;
    if (query.variables.includes(d.variable)) {
      score += 5;
      reasons.push(`measures ${d.variable}`);
    }
    if (query.topic && d.topic === query.topic) {
      score += 3;
      reasons.push(`topic “${d.topic}”`);
    }
    const placeHits = query.places.filter((p) => d.districts.includes(p));
    if (placeHits.length) {
      score += 2 * placeHits.length;
      reasons.push(`covers ${placeHits.join(", ")}`);
    }
    const y0 = Number(d.start.slice(0, 4));
    const y1 = Number(d.end.slice(0, 4));
    const yearHits = query.years.filter((y) => y >= y0 && y <= y1);
    if (yearHits.length) {
      score += 1.5 * yearHits.length;
      reasons.push(`has data for ${yearHits.join(", ")}`);
    }
    if (query.years.length && !yearHits.length) score -= 2;
    const text = `${d.title} ${d.description} ${d.tags.join(" ")} ${d.variable}`.toLowerCase();
    const kwHits = query.keywords.filter((k) => new RegExp(`\\b${k.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text));
    if (kwHits.length) {
      score += kwHits.length;
      reasons.push(`matches “${kwHits.join("”, “")}”`);
    }
    if (score <= 0 && query.collection === "All") continue;
    results.push({ ...d, score: Math.round(score * 10) / 10, reasons });
  }
  const span = (r: SearchResult) => Date.parse(r.end) - Date.parse(r.start);
  results.sort((a, b) => {
    if (ranking === "recency") return b.lastUpdated.localeCompare(a.lastUpdated) || b.score - a.score;
    if (ranking === "coverage") return b.stations.length * span(b) - a.stations.length * span(a) || b.score - a.score;
    return b.score - a.score;
  });
  return results;
}
