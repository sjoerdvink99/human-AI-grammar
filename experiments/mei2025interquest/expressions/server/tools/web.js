// @ts-check
// tool_1 — deterministic web search: execute (search + fetch), extract (parse pages), compose (results table).
import * as cheerio from 'cheerio';
import { execFile } from 'node:child_process';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const MAX_PAGES = Number(process.env.MAX_PAGES || 10);

/** @typedef {{url: string, title: string, snippet: string, html: string, site?: string, error?: string}} WebPage */

/**
 * Build the search-engine queries from search_task + inferred_interests.
 * @param {any} task @param {string[]} interests
 */
export function buildQueries(task, interests) {
  const base = (task.keywords?.[0] || task.query).trim();
  const queries = [base];
  if (interests[0]) queries.push(`${task.itemType || base} ${interests[0]}`.trim());
  return [...new Set(queries)];
}

/**
 * Parse a Brave Search result page into {url,title,snippet}.
 * Brave links go through a JS redirect, so the target URL is rebuilt from the displayed breadcrumb
 * ("https://host › path › slug"); when the breadcrumb is prettified (contains spaces) the URL is
 * marked as not fetchable and the redirect link is kept for the user to click.
 */
export function parseBraveResults(/** @type {string} */ html) {
  const $ = cheerio.load(html);
  /** @type {{url: string, site: string, title: string, snippet: string, fetchable: boolean}[]} */
  const out = [];
  $('div.snippet[data-type="web"]').each((_, el) => {
    const crumb = $(el).find('.snippet-url').first().text().trim();
    const parts = crumb.split('›').map((s) => s.trim()).filter(Boolean);
    if (!/^https?:\/\//.test(parts[0] || '')) return;
    const rest = parts.slice(1);
    const fetchable = rest.every((p) => !/\s/.test(p));
    const go = $(el).find('a[href^="/go/"]').attr('href');
    const url = fetchable ? [parts[0].replace(/\/$/, ''), ...rest].join('/') : go ? `https://search.brave.com${go}` : parts[0];
    out.push({ url, site: safeHost(parts[0]), title: $(el).find('.title').first().text().trim(), snippet: $(el).find('.content').first().text().trim(), fetchable });
  });
  return out;
}

function curlText(/** @type {string} */ url, /** @type {number} */ timeoutMs) {
  return new Promise((resolve, reject) => {
    execFile('curl', ['-sL', '--compressed', '--max-filesize', '5000000', '-m', String(Math.ceil(timeoutMs / 1000)), '-A', UA,
      '-H', 'Accept-Language: en-US,en;q=0.9', '-H', 'Accept: text/html,*/*', '-w', '\n%{http_code}', '--', url],
    { maxBuffer: 8_000_000, encoding: 'utf8' }, (err, stdout) => {
      if (err && !stdout) return reject(new Error(err.killed ? 'timeout' : `curl failed (${err.code})`));
      const cut = stdout.lastIndexOf('\n');
      const status = Number(stdout.slice(cut + 1));
      if (!(status >= 200 && status < 300)) return reject(new Error(`HTTP ${status || 'error'}`));
      resolve(stdout.slice(0, cut).slice(0, 1_500_000));
    });
  });
}

const sleep =(/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Fetch a URL as text. Uses curl by default (search engines reject Node's TLS fingerprint);
 * WEB_FETCHER=fetch switches to the built-in fetch (used by the tests' stub).
 */
async function fetchText(/** @type {string} */ url, timeoutMs = 9000) {
  if (process.env.WEB_FETCHER !== 'fetch') return curlText(url, timeoutMs);
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html' }, signal: AbortSignal.timeout(timeoutMs), redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  return text.slice(0, 1_500_000);
}

/**
 * Process 2 · [tool_1 execute]: search_task + inferred_interests → web_pages*
 * @param {any} task @param {string[]} interests
 * @returns {Promise<{queries: string[], pages: WebPage[]}>}
 */
export async function executeSearch(task, interests) {
  const queries = buildQueries(task, interests);
  /** @type {Map<string, {url: string, title: string, snippet: string, site?: string, fetchable?: boolean}>} */
  const hits = new Map();
  /** @type {string[]} */
  const searchErrors = [];
  for (const [i, q] of queries.entries()) {
    if (i > 0) await sleep(1200); // be gentle with the search engine
    const url = `https://search.brave.com/search?q=${encodeURIComponent(q)}&source=web`;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        for (const r of parseBraveResults(await fetchText(url))) if (!hits.has(r.url)) hits.set(r.url, r);
        break;
      } catch (e) {
        const msg = String(/** @type {Error} */ (e).message);
        if (msg !== 'HTTP 429' || attempt === 2) { searchErrors.push(`${q}: ${msg}`); break; }
        await sleep(2000 * (attempt + 1)); // rate limited: back off and retry
      }
    }
  }
  if (hits.size === 0) throw new Error(`Web search returned no results (${searchErrors.join('; ') || 'no matches'}). Try again in a moment.`);
  // pages we can fetch first (stable sort keeps search-engine rank within each group)
  const chosen = [...hits.values()].sort((a, b) => Number(b.fetchable !== false) - Number(a.fetchable !== false)).slice(0, MAX_PAGES);
  const pages = await Promise.all(chosen.map(async (h) => {
    if (h.fetchable === false) return { url: h.url, site: h.site, title: h.title, snippet: h.snippet, html: '', error: 'search result only' };
    try { return { url: h.url, site: h.site, title: h.title, snippet: h.snippet, html: await fetchText(h.url) }; }
    catch (e) { return { url: h.url, site: h.site, title: h.title, snippet: h.snippet, html: '', error: String(/** @type {Error} */ (e).message) }; }
  }));
  return { queries, pages };
}

const PRICE_RE = /(?:[$€£]\s?\d{1,5}(?:[.,]\d{3})*(?:[.,]\d{2})?|\d{1,5}(?:[.,]\d{2})?\s?(?:USD|EUR|GBP|€))/;
const RATING_RE = /(\d(?:\.\d)?)\s*(?:out of|\/)\s*5\b/i;
const STOP = new Set(['with', 'that', 'this', 'from', 'have', 'more', 'than', 'very', 'about', 'their', 'what', 'when', 'which', 'prefers', 'likes', 'user']);

/** Content words of a phrase (≥4 letters, no stopwords). */
const words = (/** @type {string} */ s) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w));

/** Find the sentence in `sentences` that best matches `phrase`; null if none overlaps. */
export function bestSnippet(/** @type {string[]} */ sentences, /** @type {string} */ phrase) {
  const ws = words(phrase);
  if (ws.length === 0) return null;
  let best = null, bestScore = 0;
  for (const s of sentences) {
    const low = s.toLowerCase();
    const score = ws.filter((w) => low.includes(w.slice(0, Math.max(4, w.length - 2)))).length;
    if (score > bestScore) { best = s; bestScore = score; }
  }
  return best ? (best.length > 180 ? best.slice(0, 177) + '…' : best) : null;
}

/** Collect JSON-LD objects (flattening @graph and arrays). */
function jsonLd(/** @type {cheerio.CheerioAPI} */ $) {
  /** @type {any[]} */
  const out = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const walk = (/** @type {any} */ v) => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === 'object') { out.push(v); if (v['@graph']) walk(v['@graph']); }
      };
      walk(JSON.parse($(el).text()));
    } catch { /* ignore broken JSON-LD */ }
  });
  return out;
}

/**
 * Process 2 · [tool_1 extract]: web_pages* → item_information*
 * @param {WebPage[]} pages @param {string[]} criteria @param {string[]} interests
 */
export function extractItems(pages, criteria, interests) {
  const cols = comparisonColumns(criteria, interests);
  return pages.map((p, i) => {
    const $ = cheerio.load(p.html || '<html></html>');
    const ld = jsonLd($);
    const product = ld.find((o) => /Product|Restaurant|LocalBusiness|Hotel|Book|Offer|Service/i.test(String(o['@type'])));
    const offers = Array.isArray(product?.offers) ? product.offers[0] : product?.offers;
    const meta = (/** @type {string} */ name) => $(`meta[property="${name}"], meta[name="${name}"]`).attr('content')?.trim();
    $('script, style, noscript, nav, footer, header, svg').remove();
    const text = $('body').text().replace(/\s+/g, ' ').trim();
    const sentences = [p.snippet, ...text.split(/(?<=[.!?])\s+|\s{2,}/)].filter((s) => s && s.length > 20 && s.length < 400);

    const ldPrice = offers?.price ?? offers?.lowPrice;
    const price = ldPrice != null ? `${offers?.priceCurrency ?? ''} ${ldPrice}`.trim()
      : meta('product:price:amount') ? `${meta('product:price:currency') ?? ''} ${meta('product:price:amount')}`.trim()
      : (text.match(PRICE_RE)?.[0] ?? null);
    const ldRating = product?.aggregateRating?.ratingValue;
    const rating = ldRating != null ? String(ldRating) : (text.match(RATING_RE)?.[1] ?? null);
    const image = (typeof product?.image === 'string' ? product.image : product?.image?.[0]?.url ?? product?.image?.[0]) || meta('og:image') || null;

    /** @type {Record<string, string|null>} */
    const matches = {};
    for (const c of [...cols.criteria, ...cols.interests]) matches[c] = bestSnippet(sentences, c);

    return {
      id: `item_${i + 1}`,
      title: (product?.name || meta('og:title') || $('title').first().text() || p.title || p.url).toString().trim().slice(0, 140),
      url: p.url,
      site: p.site || safeHost(p.url),
      description: (product?.description || meta('og:description') || meta('description') || p.snippet || '').toString().trim().slice(0, 300),
      price,
      rating,
      image: typeof image === 'string' ? image : null,
      fetched: !p.error,
      matches,
    };
  });
}

const FIXED_FIELDS = new Set(['item', 'title', 'source', 'site', 'price', 'rating']);
/** Criterion/interest columns without duplicates or clashes with the fixed item fields. */
export function comparisonColumns(/** @type {string[]} */ criteria, /** @type {string[]} */ interests) {
  const seen = new Set(FIXED_FIELDS);
  const keep = (/** @type {string} */ c) => { const k = c.trim().toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; };
  return { criteria: criteria.filter(keep), interests: interests.filter(keep) };
}

const safeHost = (/** @type {string} */ u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

/**
 * Process 2 · [tool_1 compose]: item_information* + search_task + inferred_interests → results_table
 * Columns: fixed item fields, then one column per criterion, then one per inferred interest.
 * Rows sorted by how many criterion/interest columns have supporting evidence.
 * @param {ReturnType<typeof extractItems>} items @param {string[]} criteria @param {string[]} interests
 */
export function composeResultsTable(items, criteria, interests) {
  ({ criteria, interests } = comparisonColumns(criteria, interests));
  const columns = [
    { key: 'title', label: 'Item', kind: 'fixed' },
    { key: 'site', label: 'Source', kind: 'fixed' },
    { key: 'price', label: 'Price', kind: 'fixed' },
    { key: 'rating', label: 'Rating', kind: 'fixed' },
    ...criteria.map((c) => ({ key: c, label: c, kind: 'criterion' })),
    ...interests.map((c) => ({ key: c, label: c, kind: 'interest' })),
  ];
  const rows = items.map((it) => ({
    id: it.id, title: it.title, url: it.url, site: it.site, price: it.price, rating: it.rating,
    image: it.image, description: it.description, cells: it.matches,
    evidence: Object.values(it.matches).filter(Boolean).length,
  })).sort((a, b) => b.evidence - a.evidence);
  return { columns, rows };
}
