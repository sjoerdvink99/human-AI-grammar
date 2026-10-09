// OpenAlex access: works, references, citing works, title search.
import type { WorkRecord } from "../shared/types.ts";
import { cachedFetch } from "./cache.ts";

const BASE = "https://api.openalex.org";
const SELECT = "id,display_name,publication_year,authorships,abstract_inverted_index,doi,locations,cited_by_count,referenced_works";

export interface RawWork {
  id: string;
  display_name: string;
  publication_year?: number;
  authorships?: { author: { display_name: string } }[];
  abstract_inverted_index?: Record<string, number[]> | null;
  doi?: string | null;
  locations?: { landing_page_url?: string | null; pdf_url?: string | null }[];
  cited_by_count?: number;
  referenced_works?: string[];
}

export const shortId = (id: string) => id.replace("https://openalex.org/", "");

function abstractFrom(inv?: Record<string, number[]> | null): string | undefined {
  if (!inv) return undefined;
  const words: string[] = [];
  for (const [w, pos] of Object.entries(inv)) for (const p of pos) words[p] = w;
  return words.filter(Boolean).join(" ");
}

function arxivFrom(w: RawWork): string | undefined {
  const d = w.doi?.match(/10\.48550\/arxiv\.(.+)$/i);
  if (d) return d[1];
  for (const l of w.locations ?? []) {
    const m = `${l.landing_page_url ?? ""} ${l.pdf_url ?? ""}`.match(/arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/);
    if (m) return m[1];
  }
  return undefined;
}

export function toRecord(w: RawWork): WorkRecord {
  const names = (w.authorships ?? []).map((a) => a.author.display_name);
  return {
    id: shortId(w.id),
    title: w.display_name ?? "(untitled)",
    year: w.publication_year,
    authors: names.length > 3 ? `${names.slice(0, 3).join(", ")} et al.` : names.join(", "),
    abstract: abstractFrom(w.abstract_inverted_index),
    arxivId: arxivFrom(w),
    doi: w.doi ?? undefined,
    citedByCount: w.cited_by_count,
  };
}

export async function workById(id: string): Promise<RawWork | null> {
  return cachedFetch(`${BASE}/works/${shortId(id)}?select=${SELECT}`, "json");
}

export async function workFromArxiv(arxivId: string): Promise<RawWork | null> {
  return cachedFetch(`${BASE}/works/doi:10.48550/arXiv.${arxivId}?select=${SELECT}`, "json");
}

const tokens = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((t) => t.length > 2));

export function titleSimilarity(a: string, b: string): number {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / Math.max(A.size, B.size);
}

export async function searchByTitle(title: string): Promise<RawWork | null> {
  const q = title.replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 200);
  if (q.length < 8) return null;
  const res = await cachedFetch(`${BASE}/works?search=${encodeURIComponent(q)}&per-page=5&select=${SELECT}`, "json");
  const results: RawWork[] = res?.results ?? [];
  let best: RawWork | null = null;
  let bestScore = 0.6;
  for (const r of results) {
    const s = titleSimilarity(title, r.display_name ?? "");
    if (s > bestScore) {
      best = r;
      bestScore = s;
    }
  }
  return best;
}

export async function worksByIds(ids: string[]): Promise<RawWork[]> {
  const out: RawWork[] = [];
  const uniq = [...new Set(ids.map(shortId))];
  for (let i = 0; i < uniq.length; i += 50) {
    const chunk = uniq.slice(i, i + 50);
    const res = await cachedFetch(`${BASE}/works?filter=openalex_id:${chunk.join("|")}&per-page=50&select=${SELECT}`, "json");
    out.push(...(res?.results ?? []));
  }
  return out;
}

export async function citingWorks(id: string, n: number): Promise<RawWork[]> {
  const res = await cachedFetch(
    `${BASE}/works?filter=cites:${shortId(id)}&sort=cited_by_count:desc&per-page=${n}&select=${SELECT}`,
    "json",
  );
  return res?.results ?? [];
}
