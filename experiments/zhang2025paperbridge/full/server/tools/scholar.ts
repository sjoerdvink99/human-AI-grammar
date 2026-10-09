// tool_1 execute: retrieve publication metadata from a public Google Scholar profile.
// (The design names a Python library; this is an equivalent Node scraper of the public profile page.)
import * as cheerio from "cheerio";
import type { Paper } from "../../shared/types.ts";
import { DEMO_PAPERS } from "./demoProfile.ts";

export function parseScholarUserId(url: string): string | null {
  try {
    const u = new URL(url.trim());
    if (!/scholar\.google\./.test(u.hostname)) return null;
    return u.searchParams.get("user");
  } catch {
    return null;
  }
}

export function parseProfileHtml(html: string, offset: number): Paper[] {
  const $ = cheerio.load(html);
  const papers: Paper[] = [];
  $("tr.gsc_a_tr").each((i, row) => {
    const title = $(row).find("a.gsc_a_at").text().trim();
    if (!title) return;
    const grays = $(row).find("div.gs_gray");
    const authors = $(grays[0]).text().trim();
    const venue = $(grays[1]).text().trim().replace(/,\s*\d{4}$/, "");
    const yearText = $(row).find("span.gsc_a_h").first().text().trim();
    const citText = $(row).find("a.gsc_a_ac").text().trim();
    papers.push({
      id: `p${offset + i + 1}`,
      title,
      authors,
      venue,
      year: /^\d{4}$/.test(yearText) ? Number(yearText) : null,
      citations: Number(citText) || 0,
    });
  });
  return papers;
}

export async function fetchScholarProfile(scholarUrl: string, maxPapers = 200): Promise<Paper[]> {
  if (scholarUrl.trim().toLowerCase() === "demo") return DEMO_PAPERS;
  const user = parseScholarUserId(scholarUrl);
  if (!user) throw new Error("Not a Google Scholar profile URL (expected …scholar.google.com/citations?user=…), or type 'demo'.");
  const all: Paper[] = [];
  for (let cstart = 0; cstart < maxPapers; cstart += 100) {
    const url = `https://scholar.google.com/citations?user=${encodeURIComponent(user)}&hl=en&cstart=${cstart}&pagesize=100&sortby=pubdate`;
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36", "Accept-Language": "en" },
    });
    if (!res.ok) throw new Error(`Google Scholar returned HTTP ${res.status}. Try again later or use 'demo'.`);
    const page = parseProfileHtml(await res.text(), all.length);
    all.push(...page);
    if (page.length < 100) break;
  }
  if (all.length === 0) throw new Error("No publications found on that profile (Scholar may be rate-limiting). Try 'demo'.");
  return all;
}
