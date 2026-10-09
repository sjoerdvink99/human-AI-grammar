// tool_1 execute: scholar_url_1 -> papers_1*
import * as cheerio from "cheerio";
import type { Paper } from "../shared/types.ts";
import { DEMO_PAPERS } from "./demo.ts";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36";

export async function fetchPapers(scholarUrl: string): Promise<Paper[]> {
  const raw = scholarUrl.trim();
  if (raw.toLowerCase() === "demo") return DEMO_PAPERS;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Enter a profile URL (Google Scholar, Semantic Scholar or DBLP), or 'demo'.");
  }
  if (url.hostname.includes("scholar.google.")) return fetchGoogleScholar(url);
  if (url.hostname.includes("semanticscholar.org")) return fetchSemanticScholar(url);
  if (url.hostname.includes("dblp.")) return fetchDblp(url);
  throw new Error(`Unsupported profile host: ${url.hostname}`);
}

async function getText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": UA, "Accept-Language": "en" } });
  if (!res.ok) throw new Error(`Fetching ${url} failed: HTTP ${res.status}`);
  return res.text();
}

async function fetchGoogleScholar(url: URL): Promise<Paper[]> {
  const user = url.searchParams.get("user");
  if (!user) throw new Error("Google Scholar URL must contain ?user=…");
  const papers: Paper[] = [];
  for (let cstart = 0; cstart < 300; cstart += 100) {
    const html = await getText(
      `https://scholar.google.com/citations?user=${encodeURIComponent(user)}&hl=en&cstart=${cstart}&pagesize=100&sortby=pubdate`,
    );
    const $ = cheerio.load(html);
    if ($("#gs_captcha_ccl, #captcha-form").length) {
      throw new Error("Google Scholar asked for a CAPTCHA. Try again later, or use a Semantic Scholar / DBLP URL.");
    }
    const rows = $("tr.gsc_a_tr");
    rows.each((_, tr) => {
      const a = $(tr).find("a.gsc_a_at");
      const grays = $(tr).find("div.gs_gray");
      const yearTxt = $(tr).find(".gsc_a_y span").text().trim();
      const href = a.attr("href") ?? a.attr("data-href");
      papers.push({
        id: `p${papers.length + 1}`,
        title: a.text().trim(),
        authors: $(grays[0]).text().trim(),
        venue: $(grays[1]).text().replace(/,\s*\d{4}$/, "").trim(),
        year: yearTxt ? Number(yearTxt) : null,
        citations: Number($(tr).find("a.gsc_a_ac").text().trim()) || 0,
        url: href ? new URL(href, "https://scholar.google.com").toString() : undefined,
      });
    });
    if (rows.length < 100) break;
  }
  if (!papers.length) throw new Error("No papers found on that Google Scholar profile.");
  return papers;
}

async function fetchSemanticScholar(url: URL): Promise<Paper[]> {
  const m = url.pathname.match(/author\/(?:[^/]+\/)?(\d+)/);
  if (!m) throw new Error("Semantic Scholar URL must look like /author/Name/12345");
  const res = await fetch(
    `https://api.semanticscholar.org/graph/v1/author/${m[1]}/papers?fields=title,authors,venue,year,citationCount,abstract,url&limit=200`,
  );
  if (!res.ok) throw new Error(`Semantic Scholar API failed: HTTP ${res.status}`);
  const json = (await res.json()) as { data: any[] };
  return json.data.map((p, i) => ({
    id: `p${i + 1}`,
    title: p.title ?? "",
    authors: (p.authors ?? []).map((a: any) => a.name).join(", "),
    venue: p.venue ?? "",
    year: p.year ?? null,
    citations: p.citationCount ?? 0,
    url: p.url,
    abstract: p.abstract ?? undefined,
  }));
}

async function fetchDblp(url: URL): Promise<Paper[]> {
  const xmlUrl = url.toString().replace(/\.html?$/, "").replace(/\/$/, "") + ".xml";
  const xml = await getText(xmlUrl);
  const $ = cheerio.load(xml, { xmlMode: true });
  const papers: Paper[] = [];
  $("r > *").each((_, el) => {
    const e = $(el);
    papers.push({
      id: `p${papers.length + 1}`,
      title: e.children("title").text().replace(/\.$/, "").trim(),
      authors: e
        .children("author")
        .map((_, a) => $(a).text())
        .get()
        .join(", "),
      venue: (e.children("booktitle").text() || e.children("journal").text()).trim(),
      year: Number(e.children("year").text()) || null,
      citations: 0,
      url: e.children("ee").first().text() || undefined,
    });
  });
  if (!papers.length) throw new Error("No papers found on that DBLP page.");
  return papers;
}
