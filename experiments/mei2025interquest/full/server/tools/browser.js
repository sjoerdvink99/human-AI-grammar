// tool_1 — browser automation and DOM interaction (Playwright Chromium).
import { chromium } from 'playwright';

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const MAX_PAGES = Number(process.env.MAX_PAGES || 6);
const SKIP_HOSTS = /(bing\.com|startpage\.com|microsoft\.com|youtube\.com|facebook\.com|instagram\.com|tiktok\.com|pinterest\.|x\.com|twitter\.com|reddit\.com)/i;
const BLOCKED_TITLE = /just a moment|access denied|attention required|captcha|are you a robot/i;
// Search engines tried in order. Bing serves degraded results to headless browsers, so it is the fallback.
const ENGINES = [
  { name: 'startpage', url: (q) => `https://www.startpage.com/do/search?q=${encodeURIComponent(q)}`, selector: 'a.result-title, a.w-gl__result-title' },
  { name: 'bing', url: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en`, selector: 'li.b_algo h2 a' },
];

/** Decode Bing's /ck/a redirect links (u=a1<base64url>). */
export function decodeBingUrl(href) {
  try {
    const u = new URL(href);
    if (!u.hostname.endsWith('bing.com')) return href;
    const raw = u.searchParams.get('u');
    if (!raw || !raw.startsWith('a1')) return null;
    return Buffer.from(raw.slice(2).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
  } catch { return null; }
}

/**
 * tool_1 execute: run the search task's queries on a search engine and visit result pages.
 * Returns a session holding the open pages (their live DOM) plus web_pages records for display.
 */
export async function visitPages(searchTask, onProgress = () => {}) {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ userAgent: UA, locale: 'en-US' });
  const urls = [];
  const searchPage = await context.newPage();
  for (const q of (searchTask.searchQueries || []).slice(0, 3)) {
    onProgress(`searching: ${q}`);
    for (const engine of ENGINES) {
      try {
        await searchPage.goto(engine.url(q), { timeout: 15000, waitUntil: 'domcontentloaded' });
        await searchPage.waitForSelector(engine.selector, { timeout: 5000 }).catch(() => {});
        const hrefs = await searchPage.$$eval(engine.selector, (as) => as.map((a) => a.href));
        const before = urls.length;
        for (const h of hrefs) {
          const url = decodeBingUrl(h);
          if (url && /^https?:/.test(url) && !SKIP_HOSTS.test(new URL(url).hostname) && !urls.includes(url)) urls.push(url);
        }
        if (urls.length > before) break; // this engine worked; otherwise try the next one
      } catch (e) { onProgress(`${engine.name} failed: ${e.message.slice(0, 60)}`); }
    }
  }
  await searchPage.close();

  // Visit candidate pages in parallel; keep up to MAX_PAGES that load with real content.
  onProgress(`visiting ${Math.min(urls.length, MAX_PAGES + 3)} pages`);
  const visited = await Promise.all(urls.slice(0, MAX_PAGES + 3).map(async (url) => {
    const page = await context.newPage();
    try {
      await page.goto(url, { timeout: 15000, waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(1000);
      const title = await page.title();
      const html = await page.content();
      if (BLOCKED_TITLE.test(title) || html.length < 5000) throw new Error('blocked or empty');
      return { page, record: { url, title, htmlLength: html.length, htmlExcerpt: html.slice(0, 1500) } };
    } catch {
      await page.close().catch(() => {});
      return null;
    }
  }));
  const pages = visited.filter(Boolean).slice(0, MAX_PAGES);
  return {
    webPages: pages.map((p) => p.record),
    pages,
    close: () => browser.close().catch(() => {}),
  };
}

/** tool_1 extract: read text blocks from each page's DOM and keep, per inferred interest, the best-matching passage. */
export async function extractItemInformation(session, inferredInterests) {
  const items = [];
  for (const { page, record } of session.pages) {
    let blocks = [];
    try {
      blocks = await page.$$eval('main p, main li, main td, main h2, main h3, article p, article li, article td, p, li, td, dd', (els) =>
        els.map((e) => e.innerText?.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length > 25 && t.length < 800));
    } catch { /* page navigated away */ }
    blocks = [...new Set(blocks)].slice(0, 1500);
    const facts = {};
    for (const interest of inferredInterests) facts[interest] = bestPassage(blocks, interest);
    items.push({ item: cleanTitle(record.title) || record.url, url: record.url, facts });
  }
  return items;
}

/** tool_1 compose: build the results table (rows = items, columns = inferred interests). */
export function composeResultsTable(itemInformation, inferredInterests) {
  return {
    columns: ['Item', ...inferredInterests, 'Source'],
    rows: itemInformation.map((it) => ({ Item: it.item, ...Object.fromEntries(inferredInterests.map((i) => [i, it.facts[i] || ''])), Source: it.url })),
  };
}

const STOP = new Set('the and for with what how its are this that from your about which into than more most does have has will can of to in on a an is or be by at as it'.split(' '));
const stem = (w) => w.replace(/(ings?|ed|es|s)$/, '');
export const keyTerms = (s) => [...new Set((String(s).toLowerCase().match(/[a-z0-9$€£%]+/g) || []).filter((w) => !STOP.has(w) && w.length > 1).map(stem))];

export function bestPassage(blocks, interest) {
  const terms = keyTerms(interest);
  if (!terms.length) return '';
  let best = null;
  let bestScore = 0;
  for (const b of blocks) {
    const words = new Set(keyTerms(b));
    let hit = 0;
    for (const t of terms) if (words.has(t)) hit++;
    if (!hit) continue;
    const score = hit / terms.length + (/\d/.test(b) ? 0.15 : 0) - b.length / 4000;
    if (score > bestScore) { bestScore = score; best = b; }
  }
  return best ? (best.length > 260 ? `${best.slice(0, 257)}…` : best) : '';
}

export function cleanTitle(t) {
  return String(t || '').split(/\s[|–—-]\s/)[0].trim();
}
