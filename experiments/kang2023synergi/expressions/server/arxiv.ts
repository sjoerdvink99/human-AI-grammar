// Fetch and parse arXiv LaTeXML HTML (arxiv.org/html or ar5iv) into a Paper with citation segments.
import * as cheerio from "cheerio";
import type { AnyNode, Element } from "domhandler";
import type { BibEntry, Paper, Paragraph, Section, Segment } from "../shared/types.ts";
import { cachedFetch } from "./cache.ts";

export function normalizeArxivId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/(\d{4}\.\d{4,5})(v\d+)?/) ?? s.match(/([a-z\-]+(?:\.[A-Z]{2})?\/\d{7})(v\d+)?/i);
  return m ? m[1] : null;
}

const clean = (s: string) => s.replace(/\s+/g, " ").trim();

export async function fetchArxivPaper(arxivId: string): Promise<Paper | null> {
  const urls = [`https://arxiv.org/html/${arxivId}`, `https://ar5iv.labs.arxiv.org/html/${arxivId}`];
  for (const url of urls) {
    const html: string | null = await cachedFetch(url, "text");
    if (!html || !html.includes("ltx_")) continue;
    const paper = parseLatexml(html, arxivId);
    if (paper.sections.length > 0) return paper;
  }
  return null;
}

export function parseBibEntry(key: string, $: cheerio.CheerioAPI, li: Element): BibEntry {
  const label = clean($(li).find(".ltx_tag_bibitem").first().text());
  const blocks = $(li)
    .find(".ltx_bibblock")
    .map((_, b) => clean($(b).text()))
    .get()
    .filter(Boolean);
  const raw = clean(blocks.join(" "));
  const authors = (blocks[0] ?? "").replace(/\.?\s*(\d{4}[a-z]?)\.?$/, "").replace(/\.$/, "");
  let title = (blocks[1] ?? blocks[0] ?? raw).replace(/\.$/, "");
  if (blocks.length === 1) title = raw;
  const yearM = raw.match(/\b(19|20)\d{2}\b/);
  const arxM = raw.match(/(?:arXiv[:\s]*|abs\/)(\d{4}\.\d{4,5})/i);
  return { key, label, title, authors, year: yearM ? Number(yearM[0]) : undefined, arxivId: arxM?.[1], raw };
}

export function parseLatexml(html: string, arxivId: string): Paper {
  const $ = cheerio.load(html);
  $(".ltx_note, .ltx_ERROR, script, style, .ltx_page_footer, .ltx_authors .ltx_contact").remove();
  $("math").each((_, m) => {
    const alt = $(m).attr("alttext");
    $(m).replaceWith(alt ? ` ${alt.length > 40 ? "[math]" : alt} ` : " ");
  });

  const bibliography: Record<string, BibEntry> = {};
  $("li.ltx_bibitem").each((_, li) => {
    const key = $(li).attr("id");
    if (key) bibliography[key] = parseBibEntry(key, $, li as Element);
  });

  const title = clean($(".ltx_title_document").first().text()) || arxivId;
  const authors = clean(
    $(".ltx_authors .ltx_personname")
      .map((_, a) => clean($(a).contents().first().text()))
      .get()
      .filter(Boolean)
      .slice(0, 8)
      .join(", "),
  );
  const abstract = clean($(".ltx_abstract p").text());

  const sections: Section[] = [];
  const bySection = new Map<string, Section>();
  let pid = 0;
  $("p.ltx_p").each((_, p) => {
    const $p = $(p);
    if ($p.closest(".ltx_bibliography, .ltx_abstract, figure, .ltx_table, .ltx_figure, .ltx_authors, .ltx_appendix").length) return;
    const sec = $p.closest("section");
    const secTitle = sec.length ? clean(sec.children(".ltx_title").first().text()) || "Body" : "Body";
    const segments: Segment[] = [];
    const pushText = (t: string) => {
      if (!t) return;
      const last = segments[segments.length - 1];
      if (last && last.kind === "text") last.text += t;
      else segments.push({ kind: "text", text: t });
    };
    const walk = (n: AnyNode) => {
      if (n.type === "text") return pushText((n as any).data.replace(/\s+/g, " "));
      if (n.type !== "tag") return;
      const el = n as Element;
      if (el.name === "cite") {
        const keys = $(el)
          .find('a[href*="#bib."]')
          .map((_, a) => ($(a).attr("href") ?? "").split("#")[1])
          .get()
          .filter((k) => k && bibliography[k]);
        const text = clean($(el).text());
        if (keys.length) segments.push({ kind: "cite", text, keys });
        else pushText(text);
        return;
      }
      el.children.forEach(walk);
    };
    p.children.forEach(walk);
    const plain = segments.map((s) => s.text).join("").trim();
    if (plain.length < 3) return;
    if (segments[0]?.kind === "text") segments[0].text = segments[0].text.trimStart();
    let s = bySection.get(secTitle);
    if (!s) {
      s = { title: secTitle, paragraphs: [] };
      bySection.set(secTitle, s);
      sections.push(s);
    }
    s.paragraphs.push({ id: `p${pid++}`, segments } as Paragraph);
  });

  if (abstract) sections.unshift({ title: "Abstract", paragraphs: [{ id: "abs", segments: [{ kind: "text", text: abstract }] }] });
  return {
    id: `arxiv:${arxivId}`,
    arxivId,
    title,
    authors,
    abstract,
    sections,
    bibliography,
    fullText: true,
  };
}
