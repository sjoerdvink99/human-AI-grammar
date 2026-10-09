// OpenAlex fallback, used when Semantic Scholar keeps rate-limiting.
// OpenAlex has no citation contexts, so edges from here carry none and
// tool_3 match falls back to abstracts for those papers.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Paper } from "../shared/types.ts";

const BASE = "https://api.openalex.org";
const CACHE_DIR = path.resolve(".cache/openalex");
fs.mkdirSync(CACHE_DIR, { recursive: true });
const SELECT = "id,title,publication_year,authorships,abstract_inverted_index,cited_by_count,doi";

async function get(q: string): Promise<any> {
  const file = path.join(CACHE_DIR, crypto.createHash("sha1").update(q).digest("hex") + ".json");
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(BASE + q, { signal: AbortSignal.timeout(30_000) });
    if (res.ok) {
      const data = await res.json();
      fs.writeFileSync(file, JSON.stringify(data));
      return data;
    }
    if (res.status === 404) return null;
    await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
  }
  throw new Error("OpenAlex unavailable");
}

const shortId = (id: string) => id.replace("https://openalex.org/", "");

function abstract(inv: Record<string, number[]> | null): string | null {
  if (!inv) return null;
  const words: string[] = [];
  for (const [w, pos] of Object.entries(inv)) for (const p of pos) words[p] = w;
  return words.join(" ").trim() || null;
}

export function oaToPaper(w: any): Paper | null {
  if (!w?.id || !w.title) return null;
  return {
    paperId: shortId(w.id),
    title: w.title,
    year: w.publication_year ?? null,
    authors: (w.authorships ?? []).map((a: any) => a.author?.display_name).filter(Boolean),
    abstract: abstract(w.abstract_inverted_index),
    tldr: null,
    citationCount: w.cited_by_count ?? null,
    url: w.doi ?? w.id,
  };
}

export const isOpenAlexId = (id: string) => /^W\d+$/.test(id);

export async function oaSearch(query: string, limit: number): Promise<Paper[]> {
  const d = await get(`/works?search=${encodeURIComponent(query)}&per-page=${limit}&select=${SELECT}`);
  return (d?.results ?? []).map(oaToPaper).filter(Boolean);
}

export async function oaBatch(ids: string[]): Promise<Paper[]> {
  const out: Paper[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const d = await get(`/works?filter=openalex_id:${chunk.join("|")}&per-page=50&select=${SELECT}`);
    out.push(...(d?.results ?? []).map(oaToPaper).filter(Boolean));
  }
  return out;
}

/** works cited by `id` */
export async function oaReferences(id: string, limit: number) {
  const d = await get(`/works?filter=cited_by:${id}&per-page=${limit}&sort=cited_by_count:desc&select=${SELECT}`);
  return ((d?.results ?? []) as any[]).map((w) => ({ paper: oaToPaper(w), contexts: [] as string[] }));
}

/** works citing `id` */
export async function oaCitations(id: string, limit: number) {
  const d = await get(`/works?filter=cites:${id}&per-page=${limit}&sort=cited_by_count:desc&select=${SELECT}`);
  return ((d?.results ?? []) as any[]).map((w) => ({ paper: oaToPaper(w), contexts: [] as string[] }));
}
