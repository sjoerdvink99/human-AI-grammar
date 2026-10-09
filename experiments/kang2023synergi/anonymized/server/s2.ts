// Semantic Scholar Graph API client (public, no key): serialised requests,
// retry with backoff on 429/5xx, and a JSON disk cache under .cache/s2.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { Paper } from "../shared/types.ts";
import { isOpenAlexId, oaBatch, oaCitations, oaReferences, oaSearch } from "./openalex.ts";

const BASE = "https://api.semanticscholar.org/graph/v1";
const CACHE_DIR = path.resolve(".cache/s2");
fs.mkdirSync(CACHE_DIR, { recursive: true });
const MIN_GAP_MS = 1100;
const API_KEY = process.env.S2_API_KEY;

let queue: Promise<unknown> = Promise.resolve();
let last = 0;

function cacheFile(key: string) {
  return path.join(CACHE_DIR, crypto.createHash("sha1").update(key).digest("hex") + ".json");
}

async function rawFetch(url: string, init?: RequestInit): Promise<any> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = Math.max(0, last + MIN_GAP_MS - Date.now());
    if (wait) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (API_KEY) headers["x-api-key"] = API_KEY;
    let res: Response;
    try {
      res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(30_000) });
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
      continue;
    }
    if (res.ok) return res.json();
    if (res.status === 404) return null;
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1500 * 2 ** Math.min(attempt, 3)));
      continue;
    }
    throw new Error(`Semantic Scholar ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  throw new RateLimited();
}

export class RateLimited extends Error {
  constructor() {
    super("Semantic Scholar is rate-limiting requests");
  }
}

// Circuit breaker: after S2 rate-limits us, use OpenAlex for a while.
let s2DownUntil = 0;
async function withFallback<T>(primary: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
  if (process.env.SOURCE === "openalex" || Date.now() < s2DownUntil) return fallback();
  try {
    return await primary();
  } catch (e) {
    if (!(e instanceof RateLimited) && !(e instanceof TypeError)) throw e;
    s2DownUntil = Date.now() + 5 * 60_000;
    console.warn("[s2] rate-limited; using OpenAlex for the next 5 minutes");
    return fallback();
  }
}

/** Serialised + cached GET/POST. */
export function s2(pathAndQuery: string, body?: unknown): Promise<any> {
  const key = pathAndQuery + (body ? JSON.stringify(body) : "");
  const file = cacheFile(key);
  if (fs.existsSync(file)) return Promise.resolve(JSON.parse(fs.readFileSync(file, "utf8")));
  const p = queue.then(async () => {
    const data = await rawFetch(BASE + pathAndQuery, body ? { method: "POST", body: JSON.stringify(body) } : undefined);
    if (data != null) fs.writeFileSync(file, JSON.stringify(data));
    return data;
  });
  queue = p.catch(() => undefined);
  return p;
}

export const PAPER_FIELDS = "paperId,title,year,authors,abstract,citationCount,url";

export function toPaper(p: any): Paper | null {
  if (!p || !p.paperId || !p.title) return null;
  return {
    paperId: p.paperId,
    title: p.title,
    year: p.year ?? null,
    authors: (p.authors ?? []).map((a: any) => a.name).filter(Boolean),
    abstract: p.abstract ?? null,
    tldr: p.tldr?.text ?? null,
    citationCount: p.citationCount ?? null,
    url: p.url ?? null,
  };
}

async function s2Search(query: string, limit = 3): Promise<Paper[]> {
  const q = encodeURIComponent(query.slice(0, 300));
  const data = await s2(`/paper/search?query=${q}&limit=${limit}&fields=${PAPER_FIELDS}`);
  return (data?.data ?? []).map(toPaper).filter(Boolean) as Paper[];
}

async function s2GetPaper(id: string): Promise<Paper | null> {
  const data = await s2(`/paper/${encodeURIComponent(id)}?fields=${PAPER_FIELDS},tldr`);
  return toPaper(data);
}

async function s2Batch(ids: string[]): Promise<Paper[]> {
  if (!ids.length) return [];
  const data = await s2(`/paper/batch?fields=${PAPER_FIELDS},tldr`, { ids });
  return ((data ?? []) as any[]).map(toPaper).filter(Boolean) as Paper[];
}

const EDGE_FIELDS = "contexts,title,year,authors,abstract,citationCount";

/** papers cited by `id`, with the citing sentences */
async function s2References(id: string, limit = 60) {
  const data = await s2(`/paper/${id}/references?fields=${EDGE_FIELDS}&limit=${limit}`);
  return ((data?.data ?? []) as any[]).map((r) => ({ paper: toPaper(r.citedPaper), contexts: (r.contexts ?? []) as string[] }));
}

/** papers citing `id`, with the citing sentences */
async function s2Citations(id: string, limit = 60) {
  const data = await s2(`/paper/${id}/citations?fields=${EDGE_FIELDS}&limit=${limit}`);
  return ((data?.data ?? []) as any[]).map((r) => ({ paper: toPaper(r.citingPaper), contexts: (r.contexts ?? []) as string[] }));
}

// ---- routed API used by the pipeline: S2 first, OpenAlex when S2 is unavailable or for OpenAlex ids ----

export const searchPapers = (q: string, limit = 3) => withFallback(() => s2Search(q, limit), () => oaSearch(q, limit));

export async function getPapersBatch(ids: string[]): Promise<Paper[]> {
  const oa = ids.filter(isOpenAlexId);
  const s = ids.filter((id) => !isOpenAlexId(id));
  return [...(s.length ? await s2Batch(s) : []), ...(oa.length ? await oaBatch(oa) : [])];
}

export async function getPaper(id: string): Promise<Paper | null> {
  if (isOpenAlexId(id)) return (await oaBatch([id]))[0] ?? null;
  return s2GetPaper(id);
}

export const getReferences = (id: string, limit = 60) =>
  isOpenAlexId(id) ? oaReferences(id, Math.min(limit, 50)) : s2References(id, limit);

export const getCitations = (id: string, limit = 60) =>
  isOpenAlexId(id) ? oaCitations(id, Math.min(limit, 50)) : s2Citations(id, limit);
