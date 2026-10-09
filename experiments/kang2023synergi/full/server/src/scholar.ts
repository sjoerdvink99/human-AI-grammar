/**
 * tool_1: scholarly metadata and citation graph API.
 * OpenAlex for works and citations, Crossref for resolving free-text bibliography entries,
 * arXiv for open-access PDF lookup. Every response is cached on disk.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './store.js';
import type { Work } from './types.js';
import { tokenize } from './model/embeddings.js';

const CACHE = path.join(DATA_DIR, 'cache');
fs.mkdirSync(CACHE, { recursive: true });

const UA = 'SystemX-research-prototype/0.1';
const OA = 'https://api.openalex.org';
const SELECT =
  'id,title,publication_year,authorships,primary_location,doi,abstract_inverted_index,cited_by_count,referenced_works,best_oa_location,locations,ids';

async function cachedFetch(url: string, kind: 'json' | 'text' = 'json'): Promise<any> {
  const key = crypto.createHash('sha1').update(url).digest('hex');
  const file = path.join(CACHE, key + (kind === 'json' ? '.json' : '.txt'));
  if (fs.existsSync(file)) {
    const raw = fs.readFileSync(file, 'utf8');
    return kind === 'json' ? JSON.parse(raw) : raw;
  }
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const withKey =
        url.startsWith(OA) && process.env.OPENALEX_API_KEY
          ? url + (url.includes('?') ? '&' : '?') + 'api_key=' + process.env.OPENALEX_API_KEY
          : url;
      const res = await fetch(withKey, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) });
      if (res.status === 404) return null;
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status} for ${url}`);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      const body = kind === 'json' ? await res.json() : await res.text();
      fs.writeFileSync(file, kind === 'json' ? JSON.stringify(body) : body);
      return body;
    } catch (e) {
      lastErr = e;
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1) ** 2));
    }
  }
  throw lastErr;
}

const shortId = (id: string) => id.replace('https://openalex.org/', '');

export function toWork(r: any): Work {
  let abstract: string | undefined;
  if (r.abstract_inverted_index) {
    const words: string[] = [];
    for (const [w, pos] of Object.entries(r.abstract_inverted_index as Record<string, number[]>))
      for (const p of pos) words[p] = w;
    abstract = words.filter(Boolean).join(' ');
  }
  const pdfUrls = new Set<string>();
  if (r.best_oa_location?.pdf_url) pdfUrls.add(r.best_oa_location.pdf_url);
  for (const l of r.locations || []) if (l.pdf_url) pdfUrls.add(l.pdf_url);
  const arxiv = (r.locations || []).find((l: any) => /arxiv\.org/.test(l.landing_page_url || ''));
  if (arxiv) pdfUrls.add(String(arxiv.landing_page_url).replace('/abs/', '/pdf/'));
  return {
    id: shortId(r.id),
    title: r.title || '(untitled)',
    year: r.publication_year,
    authors: (r.authorships || []).map((a: any) => a.author?.display_name).filter(Boolean),
    venue: r.primary_location?.source?.display_name,
    doi: r.doi ? String(r.doi).replace('https://doi.org/', '') : undefined,
    abstract,
    citedByCount: r.cited_by_count,
    referencedWorks: (r.referenced_works || []).map(shortId),
    pdfUrls: [...pdfUrls],
  };
}

export async function getWork(idOrDoi: string): Promise<Work | null> {
  const key = /^10\./.test(idOrDoi) ? `doi:${idOrDoi}` : idOrDoi;
  const r = await cachedFetch(`${OA}/works/${encodeURIComponent(key)}?select=${SELECT}`);
  return r ? toWork(r) : null;
}

/** Batch metadata lookup (50 ids per filter request). */
export async function getWorks(ids: string[]): Promise<Work[]> {
  const out: Work[] = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const r = await cachedFetch(`${OA}/works?filter=openalex_id:${chunk.join('|')}&per_page=50&select=${SELECT}`);
    out.push(...(r?.results || []).map(toWork));
  }
  return out;
}

/** Papers citing a work, most-cited first. */
export async function getCiters(id: string, limit = 50): Promise<Work[]> {
  const r = await cachedFetch(
    `${OA}/works?filter=cites:${id}&sort=cited_by_count:desc&per_page=${Math.min(limit, 200)}&select=${SELECT}`,
  );
  return (r?.results || []).map(toWork);
}

/** Resolve a free-text bibliography entry: Crossref → DOI → OpenAlex. */
export async function resolveBibliographic(raw: string): Promise<Work | null> {
  const q = raw.replace(/\s+/g, ' ').slice(0, 300);
  const doiInText = q.match(/10\.\d{4,9}\/[^\s,;]+[^\s,;.]/);
  if (doiInText) {
    const w = await getWork(doiInText[0]).catch(() => null);
    if (w) return w;
  }
  const arxivInText = q.match(/arXiv[:\s]*(\d{4}\.\d{4,5})/i);
  if (arxivInText) {
    const w = await getWork(`10.48550/arXiv.${arxivInText[1]}`).catch(() => null);
    if (w) return w;
  }
  const cr = await cachedFetch(
    `https://api.crossref.org/works?rows=3&select=DOI,title,score&query.bibliographic=${encodeURIComponent(q)}`,
  ).catch(() => null);
  for (const item of cr?.message?.items || []) {
    const title = (item.title || [''])[0];
    if (title && overlap(title, q) >= 0.7) {
      const w = await getWork(item.DOI).catch(() => null);
      if (w) return w;
    }
  }
  return null;
}

/** Fraction of title tokens present in the reference string. */
export function overlap(title: string, ref: string): number {
  const t = tokenize(title);
  if (!t.length) return 0;
  const r = new Set(tokenize(ref));
  return t.filter((w) => r.has(w)).length / t.length;
}

/** arXiv title search for an open-access PDF (stands in for web search). */
export async function findArxivPdf(title: string): Promise<string | null> {
  const q = tokenize(title).slice(0, 10).map((w) => `ti:${w}`).join('+AND+');
  if (!q) return null;
  const xml: string = await cachedFetch(`http://export.arxiv.org/api/query?search_query=${q}&max_results=3`, 'text').catch(
    () => '',
  );
  const entries = xml.split('<entry>').slice(1);
  for (const e of entries) {
    const t = (e.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
    const id = (e.match(/<id>http:\/\/arxiv\.org\/abs\/([^<]+)<\/id>/) || [])[1];
    if (id && overlap(title, t) >= 0.85 && overlap(t, title) >= 0.85) return `https://arxiv.org/pdf/${id}`;
  }
  return null;
}

/** Download a PDF (cached). Returns file path or null. */
export async function downloadPdf(url: string): Promise<string | null> {
  const dir = path.join(DATA_DIR, 'pdfs');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, crypto.createHash('sha1').update(url).digest('hex') + '.pdf');
  if (fs.existsSync(file)) return file;
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Accept: 'application/pdf' },
      redirect: 'follow',
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.subarray(0, 5).toString() !== '%PDF-') return null;
    fs.writeFileSync(file, buf);
    return file;
  } catch {
    return null;
  }
}
